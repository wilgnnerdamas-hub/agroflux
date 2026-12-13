import Fastify from "fastify";
import type { AnchorRetry } from "./chain/anchor.js";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { Config } from "./config.js";
import type { ChainGateway } from "./chain/solana.js";
import { ApiError, errorHandler } from "./errors.js";
import { AssignmentService } from "./assignment.js";
import { createAssignmentGateway, type AssignmentGateway } from "./chain/assignment.js";
import { ConfirmationService } from "./confirmation.js";
import { ListingService } from "./listing.js";
import { AdminService } from "./admin.js";
import { createCdiProvider, type CdiProvider } from "./pricing/cdi.js";
import { PricingService } from "./pricing/service.js";
import { ClimateService } from "./risk-model/climate.js";
import { createClaudeCaller, type ClaudeToolCaller } from "./ai/claude.js";
import { AiService } from "./ai/service.js";
import { createOpenAiCaller } from "./ai/openai.js";
import { Registrar } from "./registration.js";
import { routes } from "./routes.js";
import { Store } from "./store.js";
import { createPgDb, type Db } from "./db/db.js";
import { AuthService } from "./auth/service.js";
import { parseEncryptionKey } from "./auth/crypto.js";
import { demoDirectory, type PartyDirectory } from "./admin.js";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export interface AppDeps {
  config: Config;
  chain: ChainGateway;
  store?: Store;
  confirmTimeoutMs?: number;
  // Dublê da cessão nos testes. Em produção é criado a partir do config.
  assignmentGateway?: AssignmentGateway;
  // v1.3: CDI e data de cálculo injetáveis nos testes.
  cdiProvider?: CdiProvider;
  today?: () => string;
  // 11/10: dublê do Claude nos testes (em produção vem de ANTHROPIC_API_KEY).
  aiCaller?: ClaudeToolCaller;
  // Falha ao gravar no Postgres. O servidor encerra o processo para recarregar o estado do banco.
  onFatal?: (err: unknown) => void;
  // Banco e schema já abertos (testes do produto). Em produção, vêm de DATABASE_URL e do schema `public`.
  db?: Db;
  dbSchema?: string;
  // Relógio das contas (testes do 2FA).
  authNow?: () => number;
  // Repetição automática das ancoragens on-chain (pendência 12). Os testes usam esperas curtas.
  anchorRetry?: AnchorRetry;
}

export async function buildApp({ config, chain, store: given, confirmTimeoutMs, assignmentGateway, cdiProvider, today, aiCaller, onFatal, db: givenDb, dbSchema = "public", authNow, anchorRetry }: AppDeps) {
  // Postgres com DATABASE_URL; sem ela, arquivo JSON em DATA_DIR (só a demo).
  const db = givenDb ?? (config.databaseUrl ? createPgDb(config.databaseUrl) : null);
  const store = given ?? (db ? await Store.openPostgres(db, { schema: dbSchema, onFatal }) : new Store(config.dataDir));
  // v1.4 (§16): fora da demo, contas e permissões.
  const product = config.appEnv !== "demo";
  let auth: AuthService | null = null;
  if (product) {
    if (!db || !config.authEncryptionKey) throw new Error("Fora da demo, o servidor precisa de DATABASE_URL e AUTH_ENCRYPTION_KEY.");
    auth = new AuthService(db, dbSchema, parseEncryptionKey(config.authEncryptionKey), authNow, config.frontendOrigins[0]);
    await auth.init();
  }
  const directory: PartyDirectory = auth
    ? {
        funders: () => auth!.organizations("funder").map((o) => ({ id: o.id, name: o.name, type: o.funderType!, mode: "interactive" as const })),
        distributors: () => auth!.organizations("distributor").map((o) => ({ id: o.id, name: o.name })),
      }
    : demoDirectory;
  const app = Fastify({
    logger: process.env.NODE_ENV === "test" ? false : { level: "info" },
    // Atrás do proxy do provedor (Railway): o IP do cliente vem de X-Forwarded-For (limite por IP).
    trustProxy: true,
  });

  // Pendência 15: cabeçalhos de segurança (API só JSON: CSP fechada) e limite de requisições por IP.
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
  await app.register(rateLimit, {
    max: config.rateLimitPerMin,
    timeWindow: "1 minute",
    errorResponseBuilder: (_req, ctx) =>
      new ApiError(429, "RATE_LIMITED", "Muitas requisições. Tente novamente em instantes.", undefined, {
        retryAfterSeconds: Math.ceil(ctx.ttl / 1000),
      }),
  });

  await app.register(cors, {
    origin: config.frontendOrigins,
    methods: ["GET", "POST", "PUT", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Accept", "Idempotency-Key", "X-Client-Sha256", "Authorization"],
  });
  await app.register(multipart, {
    limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5 },
    throwFileSizeLimit: true,
  });

  app.setErrorHandler(errorHandler);
  // Pendência 10: a resposta só sai depois de as mudanças estarem gravadas no banco.
  app.addHook("onSend", async (_req, _reply, payload) => {
    await store.flush();
    return payload;
  });
  app.addHook("onClose", async () => {
    await store.close();
  });
  app.setNotFoundHandler((_req, reply) => {
    reply.status(404).send({ error: { code: "NOT_FOUND", message: "Rota não encontrada.", details: {} } });
  });

  const registrar = new Registrar(store, chain, confirmTimeoutMs, (msg, err) => app.log.error({ err }, msg), anchorRetry);
  registrar.resumePending();
  const confirmations = new ConfirmationService(store, chain, confirmTimeoutMs, (msg, err) => app.log.error({ err }, msg), anchorRetry);
  confirmations.resumePending();
  const bcb = cdiProvider ?? createCdiProvider();
  const cdi: CdiProvider = config.cdiFromBcb || cdiProvider ? bcb : (opts) => bcb({ ...opts, source: "manual" });
  // Chuva real por UF para o risco; o cache aquece em segundo plano com as UFs da carteira.
  const climate = config.climateFromOpenMeteo ? new ClimateService() : null;
  if (climate) void climate.warm(store.all().map((r) => r.debtor.state));
  const pricing = new PricingService(store, cdi, today, climate);
  const listings = new ListingService(store, chain, pricing, confirmTimeoutMs, (msg, err) => app.log.error({ err }, msg), !product, anchorRetry);
  listings.resumePending();

  // Função B só liga com ASSIGNMENT_ENABLED=true e a configuração completa (§5.14).
  let assignments: AssignmentService | null = null;
  let activeGateway: AssignmentGateway | null = null;
  if (config.assignmentEnabled) {
    const gateway =
      assignmentGateway ??
      (config.assignment && config.feePayerSecret
        ? createAssignmentGateway({ rpcUrl: config.solanaRpcUrl, feePayerSecret: config.feePayerSecret, ...config.assignment })
        : null);
    if (gateway) {
      activeGateway = gateway;
      assignments = new AssignmentService(store, gateway, confirmTimeoutMs, (msg, err) => app.log.error({ err }, msg));
      assignments.resumePending();
    } else {
      app.log.warn(
        "ASSIGNMENT_ENABLED=true, mas faltam carteiras (DEMO_DISTRIBUTOR_SECRET, _B_, _C_, DEMO_FUNDER_SECRET, _B_, _C_), TBRL_MINT ou ESCROW_PROGRAM_ID. Cessão desligada.",
      );
    }
  }

  const caller =
    aiCaller ??
    (config.ai ? (config.ai.provider === "openai" ? createOpenAiCaller(config.ai.apiKey, config.ai.model) : createClaudeCaller(config.ai.apiKey, config.ai.model)) : null);
  const ai = caller ? new AiService(store, pricing, caller, config.ai?.model ?? "ia (teste)") : null;

  await app.register(routes, {
    prefix: "/api/v1",
    ai,
    store,
    chain,
    registrar,
    confirmations,
    listings,
    assignments,
    assignmentGateway: activeGateway,
    pricing,
    admin: new AdminService(store, pricing, activeGateway, directory),
    auth,
    directory,
    demoResetEnabled: config.demoResetEnabled,
  });
  return { app, registrar, confirmations, listings, assignments, store, pricing, ai, auth };
}
