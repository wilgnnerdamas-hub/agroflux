import "dotenv/config";
import path from "node:path";
import type { DistributorId, FunderId } from "./types.js";

// Tesouraria fixa no programa de escrow (constante TREASURY em blockchain/programs/agroflux-escrow/src/lib.rs).
export const DEFAULT_TREASURY = "8j5HxEYAX1hFToDWjBQsvvKYafAc67qr76xjq5K53XVq";

// Leitura das variáveis de ambiente. A secret da carteira nunca é logada.
export type AppEnv = "demo" | "staging" | "production";

export interface Config {
  /** Ambiente (`APP_ENV`): `demo` é a demonstração pública na Devnet; `staging` e `production` são o produto. */
  appEnv: AppEnv;
  /** Requisições por minuto por IP (`RATE_LIMIT_PER_MIN`). */
  rateLimitPerMin: number;
  port: number;
  frontendOrigins: string[];
  solanaRpcUrl: string;
  feePayerSecret: string | null;
  dataDir: string;
  /** Chave (32 bytes, base64) que cifra os segredos do 2FA (`AUTH_ENCRYPTION_KEY`). Obrigatória fora da demo. */
  authEncryptionKey: string | null;
  /** Postgres (`DATABASE_URL`). Sem ela, o estado fica em `DATA_DIR/db.json` (só na demo). */
  databaseUrl: string | null;
  demoResetEnabled: boolean;
  assignmentEnabled: boolean;
  // Função B (§6.4): carteiras de demonstração, mint tBRL-DEMO e programa de escrow. Secrets só no .env.
  // v1.2: uma carteira por financiador demo (A = DEMO_FUNDER_SECRET, B e C novas).
  // v1.3: uma carteira por distribuidora demo e a tesouraria da AgroFlux (só o endereço público).
  assignment: {
    distributorSecrets: Record<DistributorId, string>;
    funderSecrets: Record<FunderId, string>;
    settlementMint: string;
    escrowProgramId: string;
    treasury: string;
  } | null;
  /** Busca o CDI na API do Banco Central (`CDI_SOURCE=manual` desliga). */
  cdiFromBcb: boolean;
  /** Chuva real por UF (Open-Meteo) no risco. */
  climateFromOpenMeteo: boolean;
  /** Analista de IA: OpenAI (`OPENAI_API_KEY`) ou Anthropic (`ANTHROPIC_API_KEY`); sem chave, desligado. */
  ai: { provider: "openai" | "anthropic"; apiKey: string; model: string } | null;
}

const APP_ENVS: AppEnv[] = ["demo", "staging", "production"];

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const appEnv = (env.APP_ENV?.trim() || "demo") as AppEnv;
  if (!APP_ENVS.includes(appEnv)) throw new Error(`APP_ENV inválido: use ${APP_ENVS.join(", ")}.`);
  const config: Config = {
    appEnv,
    rateLimitPerMin: Number(env.RATE_LIMIT_PER_MIN ?? 300),
    port: Number(env.PORT ?? 4000),
    frontendOrigins: (env.FRONTEND_ORIGIN ?? "http://localhost:3000")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    solanaRpcUrl: env.SOLANA_RPC_URL || "https://api.devnet.solana.com",
    feePayerSecret: env.SOLANA_FEE_PAYER_SECRET?.trim() || null,
    dataDir: path.resolve(env.DATA_DIR || "./data"),
    databaseUrl: env.DATABASE_URL?.trim() || null,
    authEncryptionKey: env.AUTH_ENCRYPTION_KEY?.trim() || null,
    demoResetEnabled: env.DEMO_RESET_ENABLED === "true",
    assignmentEnabled: env.ASSIGNMENT_ENABLED === "true",
    assignment:
      env.DEMO_DISTRIBUTOR_SECRET && env.DEMO_DISTRIBUTOR_B_SECRET && env.DEMO_DISTRIBUTOR_C_SECRET &&
      env.DEMO_FUNDER_SECRET && env.DEMO_FUNDER_B_SECRET && env.DEMO_FUNDER_C_SECRET && env.TBRL_MINT && env.ESCROW_PROGRAM_ID
        ? {
            distributorSecrets: {
              dst_a: env.DEMO_DISTRIBUTOR_SECRET.trim(),
              dst_b: env.DEMO_DISTRIBUTOR_B_SECRET.trim(),
              dst_c: env.DEMO_DISTRIBUTOR_C_SECRET.trim(),
            },
            treasury: env.AGROFLUX_TREASURY?.trim() || DEFAULT_TREASURY,
            funderSecrets: { fnd_a: env.DEMO_FUNDER_SECRET.trim(), fnd_b: env.DEMO_FUNDER_B_SECRET.trim(), fnd_c: env.DEMO_FUNDER_C_SECRET.trim() },
            settlementMint: env.TBRL_MINT.trim(),
            escrowProgramId: env.ESCROW_PROGRAM_ID.trim(),
          }
        : null,
    cdiFromBcb: env.CDI_SOURCE !== "manual",
    /** Lê a chuva real por UF no Open-Meteo para o risco (`CLIMATE_SOURCE=off` desliga). */
    climateFromOpenMeteo: env.CLIMATE_SOURCE !== "off",
    ai: env.OPENAI_API_KEY?.trim()
      ? { provider: "openai", apiKey: env.OPENAI_API_KEY.trim(), model: env.OPENAI_MODEL?.trim() || "gpt-4.1" }
      : env.ANTHROPIC_API_KEY?.trim()
        ? { provider: "anthropic", apiKey: env.ANTHROPIC_API_KEY.trim(), model: env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5" }
        : null,
  };
  assertSafeConfig(config);
  return config;
}

// Fora da demo, recusa subir com configuração própria da demonstração (pendências 5 e 15).
export function assertSafeConfig(c: Config) {
  if (c.appEnv === "demo") return;
  const problems: string[] = [];
  if (!c.databaseUrl) problems.push("DATABASE_URL é obrigatória fora da demo (Postgres).");
  if (!c.authEncryptionKey || Buffer.from(c.authEncryptionKey, "base64").length !== 32)
    problems.push("AUTH_ENCRYPTION_KEY (32 bytes em base64) é obrigatória fora da demo. Gere com: openssl rand -base64 32");
  // G8: sem carteira sem custódia (pendência 7), a cessão tokenizada fica só na demo.
  if (c.assignmentEnabled) problems.push("ASSIGNMENT_ENABLED=true só é permitido com APP_ENV=demo (pendência 7).");
  if (c.demoResetEnabled) problems.push("DEMO_RESET_ENABLED=true só é permitido com APP_ENV=demo.");
  if (c.frontendOrigins.some((o) => !o.startsWith("https://")))
    problems.push("FRONTEND_ORIGIN precisa listar só origens https fora da demo.");
  if (!Number.isFinite(c.rateLimitPerMin) || c.rateLimitPerMin <= 0) problems.push("RATE_LIMIT_PER_MIN precisa ser maior que zero.");
  if (problems.length) throw new Error(`Configuração insegura para APP_ENV=${c.appEnv}: ${problems.join(" ")}`);
}
