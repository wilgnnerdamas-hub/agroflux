import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AssignmentGateway } from "./chain/assignment.js";
import type { ChainGateway } from "./chain/solana.js";
import { ApiError } from "./errors.js";
import { listFunders } from "./funders.js";
import { getTerms, type ListingService } from "./listing.js";
import { marketplace, portfolio } from "./marketplace.js";
import { listOffers, proposeOffer, quoteOffer, selectOffer } from "./offers.js";
import type { AdminService, PartyDirectory } from "./admin.js";
import { canSee, POLICY } from "./auth/policy.js";
import type { AuthContext, AuthService, RequestMeta } from "./auth/service.js";
import { listDistributors } from "./distributors.js";
import type { PricingService } from "./pricing/service.js";
import { mergeSettings } from "./pricing/settings.js";
import type { Receivable } from "./types.js";
import { transparency } from "./transparency.js";
import type { AssignmentService } from "./assignment.js";
import type { ConfirmationService } from "./confirmation.js";
import type { Registrar } from "./registration.js";
import { resetDemo } from "./seed.js";
import { createReceivable, getReceivable, listReceivables, type UploadedDocument } from "./receivables.js";
import type { AiService } from "./ai/service.js";
import { verifyDocument } from "./verify-document.js";
import type { Store } from "./store.js";
import type { Health } from "./types.js";
import { detectMime, validateReceivableInput } from "./validation.js";
import { verifyReceivable } from "./verification.js";

export const API_VERSION = "1.5.0";

declare module "fastify" {
  interface FastifyRequest {
    /** v1.4: sessão resolvida pelo guarda de acesso (só fora da demo). */
    auth?: AuthContext;
  }
}
const FILE_MESSAGE = "Envie um PDF, PNG ou JPEG de até 5 MB.";

export interface RouteDeps {
  store: Store;
  chain: ChainGateway;
  registrar: Registrar;
  confirmations: ConfirmationService;
  listings: ListingService;
  assignments: AssignmentService | null;
  assignmentGateway: AssignmentGateway | null;
  pricing: PricingService;
  admin: AdminService;
  demoResetEnabled: boolean;
  ai: AiService | null;
  // v1.4: contas e permissões. null na demo (sem login, D18).
  auth: AuthService | null;
  directory: PartyDirectory;
}

type IdParams = { Params: { id: string } };
type OfferParams = { Params: { id: string; offerId: string } };
type TokenParams = { Params: { token: string } };
type FunderParams = { Params: { id: string } };
type MarketQuery = { Querystring: { funderId?: string } };
type ListQuery = { Querystring: { distributorId?: string } };

const idempotencyKey = (req: FastifyRequest) => {
  const header = req.headers["idempotency-key"];
  return (Array.isArray(header) ? header[0] : header)?.trim() || undefined;
};

async function readMultipart(req: FastifyRequest) {
  if (!req.isMultipart()) {
    throw new ApiError(400, "BAD_REQUEST", "Envie os dados como multipart/form-data, com as partes data e document.");
  }
  let data: string | undefined;
  let document: UploadedDocument | undefined;
  for await (const part of req.parts()) {
    if (part.type === "file") {
      const bytes = await part.toBuffer();
      if (part.fieldname === "document") document = { filename: part.filename || "documento", mimeType: part.mimetype, bytes };
    } else if (part.fieldname === "data") {
      data = String(part.value);
    }
  }
  return { data, document };
}

export async function routes(api: FastifyInstance, deps: RouteDeps) {
  const { store, chain, registrar, confirmations, listings, assignments, assignmentGateway, pricing, admin, demoResetEnabled, ai, auth, directory } = deps;
  const wallets = assignmentGateway?.parties.funderWallets ?? null;
  // v1.3: toda resposta com recebível leva o risco calculado na hora.
  const out = (r: Receivable) => pricing.present(r);
  const meta = (req: FastifyRequest): RequestMeta => ({ ip: req.ip, userAgent: req.headers["user-agent"] ?? null });
  // v1.4: empresa da sessão (fora da demo) ou nada (demo).
  const orgOf = (req: FastifyRequest) => req.auth?.organization ?? null;
  const sessionFunder = (req: FastifyRequest) => {
    const o = orgOf(req);
    return o?.kind === "funder" ? { id: o.id, name: o.name, type: o.funderType! } : undefined;
  };

  // v1.4 (§16.3): guarda de acesso. Roda antes de ler o corpo; a regra de cada rota está em auth/policy.ts.
  if (auth) {
    // Toda rota precisa de regra: sem ela o servidor não sobe (evita rota nova aberta por esquecimento).
    api.addHook("onRoute", (opts) => {
      for (const method of [opts.method].flat()) {
        if (method === "HEAD" || method === "OPTIONS") continue;
        const key = `${method} ${opts.url.replace(/^\/api\/v1/, "")}`;
        if (!POLICY[key]) throw new Error(`Rota sem regra de acesso em auth/policy.ts: ${key}`);
      }
    });
    api.addHook("onRequest", async (req) => {
      const url = req.routeOptions.url?.replace(/^\/api\/v1/, "");
      if (!url) return; // rota inexistente: segue para o 404
      const rule = POLICY[`${req.method} ${url}`];
      if (!rule) throw new ApiError(403, "FORBIDDEN", "Você não tem permissão para esta ação.");
      if (rule.public) return;
      const header = req.headers.authorization ?? "";
      const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
      const ctx = token ? await auth.resolve(token) : null;
      if (!ctx) throw new ApiError(401, "UNAUTHENTICATED", "Entre na sua conta para continuar.");
      if (ctx.mfaSetupRequired && !rule.duringMfaSetup) {
        throw new ApiError(403, "FORBIDDEN", "Ative a verificação em duas etapas (2FA) para continuar.", undefined, { mfaSetupRequired: true });
      }
      if (!rule.kinds?.includes(ctx.organization.kind) || (rule.admin && ctx.user.role !== "admin")) {
        throw new ApiError(403, "FORBIDDEN", "Você não tem permissão para esta ação.");
      }
      if (rule.receivable) {
        const r = store.get((req.params as { id?: string }).id ?? "");
        // Recebível de outra empresa: 404, para não revelar que existe.
        if (!r || !canSee(ctx, r, store)) throw new ApiError(404, "NOT_FOUND", "Recebível não encontrado.");
      }
      req.auth = ctx;
    });
  }

  api.get("/health", async (): Promise<Health> => {
    const solana = await chain.health();
    const assignment = assignments !== null;
    return {
      status: "ok",
      version: API_VERSION,
      cluster: "devnet",
      solana,
      features: { debtorConfirmation: true, assignment, marketplace: true, doubleSpendProof: assignment, ai: ai !== null },
    };
  });

  api.get<ListQuery>("/receivables", async (req) => {
    const org = orgOf(req);
    // v1.4: a distribuidora só vê as suas; a plataforma pode filtrar.
    return listReceivables(store, pricing, org?.kind === "distributor" ? org.id : req.query.distributorId);
  });

  api.post("/receivables", async (req, reply) => {
    const { data, document } = await readMultipart(req);
    if (data === undefined) throw new ApiError(400, "BAD_REQUEST", "A parte data está ausente.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      throw new ApiError(400, "BAD_REQUEST", "A parte data não é um JSON válido.");
    }

    // v1.4: no produto, a distribuidora é a empresa da sessão (o campo do cliente é ignorado).
    const owner = orgOf(req);
    if (owner && parsed && typeof parsed === "object") delete (parsed as Record<string, unknown>).distributorId;
    const result = validateReceivableInput(parsed, undefined, { requireInvoice: !!auth });
    const fieldErrors = result.ok ? {} : { ...result.fieldErrors };
    if (!document || document.bytes.length === 0) fieldErrors.document = FILE_MESSAGE;
    if (Object.keys(fieldErrors).length || !result.ok || !document) {
      throw new ApiError(422, "VALIDATION_ERROR", "Alguns campos precisam de ajuste.", fieldErrors);
    }

    const mimeType = detectMime(document.bytes);
    if (!mimeType) throw new ApiError(415, "UNSUPPORTED_FILE_TYPE", FILE_MESSAGE);

    const header = req.headers["x-client-sha256"];
    const clientSha256 = Array.isArray(header) ? header[0] : header;
    const receivable = createReceivable(store, result.value, { ...document, mimeType }, clientSha256, owner ? { id: owner.id, name: owner.name } : undefined);
    if (auth && req.auth) await auth.audit("receivable.created", req.auth, receivable.id, { reference: receivable.reference }, meta(req));
    // 11/10: a IA confere o documento em segundo plano (quando configurada).
    return reply.status(201).send(out(ai ? ai.startDocumentCheck(receivable.id) : receivable));
  });

  // 11/10: conferência do documento (repetir) e parecer de risco por IA.
  api.post<IdParams>("/receivables/:id/document-check", async (req, reply) => {
    if (!ai) throw new ApiError(503, "AI_UNAVAILABLE", "A análise por IA não está configurada neste ambiente.");
    return reply.status(202).send(out(ai.startDocumentCheck(req.params.id)));
  });

  api.post<IdParams & { Body: { lang?: string } }>("/receivables/:id/risk-memo", async (req) => {
    if (!ai) throw new ApiError(503, "AI_UNAVAILABLE", "A análise por IA não está configurada neste ambiente.");
    const lang = req.body?.lang === "en" ? "en" : "pt";
    return { memo: await ai.riskMemo(req.params.id, lang) };
  });

  api.get<IdParams>("/receivables/:id", async (req) => out(getReceivable(store, req.params.id)));

  // 11/10: verificador público por hash do documento (registro, etapas e trava on-chain).
  api.get<{ Params: { sha256: string } }>("/verify/:sha256", async (req) => verifyDocument(store, assignmentGateway, req.params.sha256));

  api.post<IdParams>("/receivables/:id/register", async (req, reply) => {
    const header = req.headers["idempotency-key"];
    const key = (Array.isArray(header) ? header[0] : header)?.trim() || undefined;
    const receivable = await registrar.register(req.params.id, key);
    return reply.status(202).send({ receivable: out(receivable) });
  });

  api.get<IdParams>("/receivables/:id/verification", async (req) => verifyReceivable(store, chain, req.params.id, assignmentGateway));

  api.get<IdParams>("/receivables/:id/offers", async (req) => {
    const list = listOffers(store, req.params.id);
    // v1.4: o financiador vê só a própria proposta.
    const org = orgOf(req);
    return org?.kind === "funder" ? { ...list, items: list.items.filter((o) => o.funder.id === org.id) } : list;
  });

  api.post<OfferParams>("/receivables/:id/offers/:offerId/select", async (req) => {
    const r = selectOffer(store, req.params.id, req.params.offerId);
    if (auth && req.auth) await auth.audit("offer.selected", req.auth, r.id, { offerId: req.params.offerId }, meta(req));
    return out(r);
  });

  // v1.2: publicação com termo de coobrigação, propostas, visão do financiador e transparência (§5.15–5.23).
  api.get("/terms", async () => getTerms());
  api.post<IdParams>("/receivables/:id/publish", async (req, reply) => {
    const receivable = await listings.publish(req.params.id, req.body, idempotencyKey(req));
    return reply.status(202).send({ receivable: out(receivable) });
  });
  api.post<IdParams>("/receivables/:id/publish/register", async (req, reply) => {
    const receivable = await listings.retryRegister(req.params.id, idempotencyKey(req));
    return reply.status(202).send({ receivable: out(receivable) });
  });
  api.post<IdParams>("/receivables/:id/offers", async (req, reply) => {
    const { offer, receivable } = await proposeOffer(store, pricing, req.params.id, req.body, sessionFunder(req));
    if (auth && req.auth) await auth.audit("offer.proposed", req.auth, receivable.id, { offerId: offer.id, spreadBps: offer.spreadBps }, meta(req));
    return reply.status(201).send({ offer, receivable: out(receivable) });
  });
  // v1.3 (§15.1): simulação de preço, sem alterar estado.
  api.post<IdParams>("/receivables/:id/quote", async (req) => quoteOffer(store, pricing, req.params.id, req.body, sessionFunder(req)));
  api.get("/pricing/reference", async () => pricing.reference());
  // v1.4: no produto, as listas vêm das empresas cadastradas.
  api.get("/distributors", async () =>
    auth
      ? { items: directory.distributors().map((d) => ({ ...d, wallet: null, isSimulated: false })) }
      : { items: listDistributors(assignmentGateway?.parties.distributorWallets ?? null) },
  );
  api.get("/funders", async () =>
    auth ? { items: directory.funders().map((f) => ({ ...f, wallet: null, isSimulated: false })) } : { items: listFunders(wallets) },
  );
  api.get<MarketQuery>("/marketplace", async (req) => {
    const org = orgOf(req);
    return marketplace(store, pricing, org?.kind === "funder" ? org.id : req.query.funderId);
  });
  api.get<FunderParams>("/funders/:id/portfolio", async (req) => {
    const org = orgOf(req);
    if (!auth) return portfolio(store, req.params.id, wallets);
    // v1.4: o financiador só vê a própria carteira; a plataforma vê qualquer uma.
    const target = auth.organization(req.params.id);
    if (!target || target.kind !== "funder" || (org?.kind === "funder" && org.id !== target.id)) throw new ApiError(404, "NOT_FOUND", "Financiador não encontrado.");
    return portfolio(store, target.id, null, { id: target.id, name: target.name, type: target.funderType!, mode: "interactive", wallet: null, isSimulated: false });
  });
  api.get("/transparency", async () => transparency(store, chain, assignmentGateway));

  // v1.3 (§15.5): painel de administração (sem senha na demo).
  api.get("/admin/overview", async () => admin.overview());
  api.get("/admin/receivables", async () => admin.receivables());
  api.get("/admin/funders", async () => admin.funders());
  api.get("/admin/distributors", async () => admin.distributors());
  api.get("/admin/revenue", async () => admin.revenue());
  api.get("/admin/risk", async () => admin.risk());
  api.get("/admin/settings", async () => store.getSettings());
  api.put("/admin/settings", async (req) => {
    const before = store.getSettings();
    const next = mergeSettings(before, req.body);
    store.putSettings(next);
    if (auth && req.auth) await auth.audit("settings.updated", req.auth, null, { before, after: next }, meta(req));
    return next;
  });

  // v1.4 (§16.2): contas, empresas e convites. Só fora da demo.
  if (auth) {
    const ctx = (req: FastifyRequest) => req.auth!;
    api.post("/auth/login", async (req) => auth.login(req.body, meta(req)));
    api.post("/auth/mfa/verify", async (req) => auth.verifyMfa(req.body, meta(req)));
    api.get("/auth/me", async (req) => ({ user: ctx(req).user, organization: ctx(req).organization, mfaSetupRequired: ctx(req).mfaSetupRequired }));
    api.post("/auth/mfa/setup", async (req) => auth.setupMfa(ctx(req)));
    api.post("/auth/mfa/enable", async (req) => auth.enableMfa(ctx(req), req.body, meta(req)));
    api.post("/auth/logout", async (req, reply) => {
      await auth.logout(ctx(req), meta(req));
      return reply.status(204).send();
    });
    api.post("/auth/password", async (req, reply) => {
      await auth.changePassword(ctx(req), req.body, meta(req));
      return reply.status(204).send();
    });
    api.get<TokenParams>("/auth/invitations/:token", async (req) => auth.invitationSummary(req.params.token));
    api.post<TokenParams>("/auth/invitations/:token/accept", async (req, reply) => reply.status(201).send(await auth.acceptInvitation(req.params.token, req.body, meta(req))));
    api.get("/organization/users", async (req) => ({ items: await auth.listUsers(ctx(req).organization.id) }));
    api.post("/organization/invitations", async (req, reply) =>
      reply.status(201).send(await auth.createInvitation(ctx(req).organization.id, req.body, ctx(req), meta(req))),
    );
    api.get("/admin/organizations", async () => ({ items: auth.organizations() }));
    api.post("/admin/organizations", async (req, reply) => reply.status(201).send(await auth.createOrganization(req.body, ctx(req), meta(req))));
    api.post<FunderParams>("/admin/organizations/:id/invitations", async (req, reply) =>
      reply.status(201).send(await auth.createInvitation(req.params.id, req.body, ctx(req), meta(req))),
    );
  }

  // v1.1: confirmação do sacado (§5.10–5.13).
  api.post<IdParams>("/receivables/:id/debtor-confirmation", async (req, reply) =>
    reply.status(201).send((({ receivable, ...rest }) => ({ ...rest, receivable: out(receivable) }))(confirmations.request(req.params.id))),
  );
  api.post<IdParams>("/receivables/:id/debtor-confirmation/register", async (req, reply) => {
    const receivable = await confirmations.retryRegister(req.params.id, idempotencyKey(req));
    return reply.status(202).send({ receivable: out(receivable) });
  });
  api.get<TokenParams>("/confirmations/:token", async (req) => confirmations.getSummary(req.params.token));
  api.post<TokenParams>("/confirmations/:token/confirm", async (req, reply) =>
    reply.status(202).send(confirmations.confirm(req.params.token)),
  );
  api.post<TokenParams>("/confirmations/:token/decline", async (req) => confirmations.decline(req.params.token));

  // v1.1: cessão tokenizada (§5.14). Só existe com a função B ligada; sem isso, cai no 404 padrão.
  if (assignments) {
    api.post<IdParams>("/receivables/:id/assignment", async (req, reply) => {
      const receivable = await assignments.request(req.params.id, idempotencyKey(req));
      return reply.status(202).send({ receivable: out(receivable) });
    });
    api.post<IdParams>("/receivables/:id/maturity-payment", async (req, reply) => {
      const receivable = await assignments.requestMaturityPayment(req.params.id);
      return reply.status(202).send({ receivable: out(receivable) });
    });
    api.post<IdParams>("/receivables/:id/assignment/double-spend-test", async (req, reply) => {
      const receivable = await assignments.requestDoubleSpendProof(req.params.id);
      return reply.status(202).send({ receivable: out(receivable) });
    });
  }

  // Só existe com DEMO_RESET_ENABLED=true; sem isso, cai no 404 padrão.
  if (demoResetEnabled) {
    api.post("/demo/reset", async (_req, reply) => {
      await resetDemo(store, registrar, confirmations, listings, assignments);
      return reply.status(204).send();
    });
  }
}
