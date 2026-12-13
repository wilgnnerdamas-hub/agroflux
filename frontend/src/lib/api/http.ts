import type { AgroFluxApi } from "./client";
import { ApiError } from "./errors";
import type {
  AdminDistributorRow,
  AdminFunderRow,
  AdminOverview,
  AdminReceivableRow,
  AdminRevenue,
  AdminRisk,
  Distributor,
  PricingReference,
  RiskMemo,
  DocumentVerification,
  Quote,
  Settings,
  ConfirmationSummary,
  Funder,
  Marketplace,
  Offer,
  Portfolio,
  Terms,
  Transparency,
  CreateReceivableInput,
  DebtorConfirmationRequest,
  Health,
  OfferList,
  Receivable,
  ReceivableList,
  Verification,
  InvitationLink,
  InvitationSummary,
  LoginResult,
  Me,
  Organization,
  Session,
  User,
} from "../types";
import { PRODUCT } from "../env";
import { clearToken, getToken, SESSION_EXPIRED_EVENT } from "../token";

const TIMEOUT_MS = 20_000;

function authHeader(): Record<string, string> {
  if (!PRODUCT || typeof window === "undefined") return {};
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

export function createHttpApi(baseUrl: string): AgroFluxApi {
  const base = baseUrl.replace(/\/+$/, "");

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        ...init,
        signal: controller.signal,
        headers: { Accept: "application/json", ...authHeader(), ...(init.headers ?? {}) },
        cache: "no-store",
      });
    } catch {
      throw new ApiError(
        "NETWORK_ERROR",
        "Não foi possível falar com o servidor. Verifique a conexão e tente novamente.",
      );
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 204) return undefined as T;
    let body: unknown = undefined;
    try {
      body = await res.json();
    } catch {
      /* corpo vazio ou não-JSON */
    }
    if (!res.ok) {
      const err = ApiError.fromBody(res.status, body);
      // Sessão vencida ou revogada: limpa o token e avisa o app, que leva para /entrar (§16.5).
      if (PRODUCT && err.code === "UNAUTHENTICATED" && getToken()) {
        clearToken();
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
      throw err;
    }
    return body as T;
  }

  return {
    mode: "http",
    // v1.4 (§16.2): contas e sessão.
    login: (email, password) => request<LoginResult>("/auth/login", { method: "POST", ...json({ email, password }) }),
    verifyMfa: (challenge, code) => request<Session>("/auth/mfa/verify", { method: "POST", ...json({ challenge, code }) }),
    me: () => request<Me>("/auth/me"),
    setupMfa: () => request<{ secret: string; otpauthUrl: string }>("/auth/mfa/setup", { method: "POST", ...json({}) }),
    enableMfa: (code) => request<Me>("/auth/mfa/enable", { method: "POST", ...json({ code }) }),
    logout: () => request<void>("/auth/logout", { method: "POST", ...json({}) }),
    changePassword: (currentPassword, newPassword) => request<void>("/auth/password", { method: "POST", ...json({ currentPassword, newPassword }) }),
    getInvitation: (token) => request<InvitationSummary>(`/auth/invitations/${encodeURIComponent(token)}`),
    acceptInvitation: (token, name, password) =>
      request<Session>(`/auth/invitations/${encodeURIComponent(token)}/accept`, { method: "POST", ...json({ name, password }) }),
    listOrgUsers: () => request<{ items: User[] }>("/organization/users"),
    inviteOrgUser: (email, role) => request<InvitationLink>("/organization/invitations", { method: "POST", ...json({ email, role }) }),
    adminOrganizations: () => request<{ items: Organization[] }>("/admin/organizations"),
    adminCreateOrganization: (input) => request<Organization>("/admin/organizations", { method: "POST", ...json(input) }),
    adminInviteToOrganization: (orgId, email, role) =>
      request<InvitationLink>(`/admin/organizations/${encodeURIComponent(orgId)}/invitations`, { method: "POST", ...json({ email, role }) }),
    health: () => request<Health>("/health"),
    listReceivables: (distributorId) => request<ReceivableList>(`/receivables${distributorId ? `?distributorId=${encodeURIComponent(distributorId)}` : ""}`),
    getReceivable: (id) => request<Receivable>(`/receivables/${encodeURIComponent(id)}`),
    async createReceivable(input: CreateReceivableInput, document: File, clientSha256?: string) {
      const form = new FormData();
      form.append("data", JSON.stringify(input));
      form.append("document", document, document.name);
      return request<Receivable>("/receivables", {
        method: "POST",
        body: form,
        headers: clientSha256 ? { "X-Client-Sha256": clientSha256 } : undefined,
      });
    },
    async registerReceivable(id, idempotencyKey) {
      const r = await request<{ receivable: Receivable }>(`/receivables/${encodeURIComponent(id)}/register`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
      });
      return r.receivable;
    },
    getVerification: (id) => request<Verification>(`/receivables/${encodeURIComponent(id)}/verification`),
    listOffers: (id) => request<OfferList>(`/receivables/${encodeURIComponent(id)}/offers`),
    selectOffer: (id, offerId) =>
      request<Receivable>(
        `/receivables/${encodeURIComponent(id)}/offers/${encodeURIComponent(offerId)}/select`,
        { method: "POST" },
      ),
    requestDebtorConfirmation: (id) =>
      request<DebtorConfirmationRequest>(`/receivables/${encodeURIComponent(id)}/debtor-confirmation`, { method: "POST" }),
    async retryDebtorConfirmationRegister(id, idempotencyKey) {
      const r = await request<{ receivable: Receivable }>(`/receivables/${encodeURIComponent(id)}/debtor-confirmation/register`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
      });
      return r.receivable;
    },
    getConfirmation: (token) => request<ConfirmationSummary>(`/confirmations/${encodeURIComponent(token)}`),
    confirmDebtor: (token) => request<ConfirmationSummary>(`/confirmations/${encodeURIComponent(token)}/confirm`, { method: "POST" }),
    declineDebtor: (token) => request<ConfirmationSummary>(`/confirmations/${encodeURIComponent(token)}/decline`, { method: "POST" }),
    async requestAssignment(id, idempotencyKey) {
      const r = await request<{ receivable: Receivable }>(`/receivables/${encodeURIComponent(id)}/assignment`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
      });
      return r.receivable;
    },
    getTerms: () => request<Terms>("/terms"),
    async publish(id, termsVersion, idempotencyKey) {
      const r = await request<{ receivable: Receivable }>(`/receivables/${encodeURIComponent(id)}/publish`, {
        method: "POST",
        body: JSON.stringify({ acceptTerms: true, termsVersion }),
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      });
      return r.receivable;
    },
    async retryPublishRegister(id, idempotencyKey) {
      const r = await request<{ receivable: Receivable }>(`/receivables/${encodeURIComponent(id)}/publish/register`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
      });
      return r.receivable;
    },
    proposeOffer: (id, input) =>
      request<{ offer: Offer; receivable: Receivable }>(`/receivables/${encodeURIComponent(id)}/offers`, {
        method: "POST",
        body: JSON.stringify(input),
        headers: { "Content-Type": "application/json" },
      }),
    listFunders: () => request<{ items: Funder[] }>("/funders"),
    getMarketplace: (funderId) => request<Marketplace>(`/marketplace?funderId=${encodeURIComponent(funderId)}`),
    getPortfolio: (funderId) => request<Portfolio>(`/funders/${encodeURIComponent(funderId)}/portfolio`),
    async requestDoubleSpendProof(id) {
      const r = await request<{ receivable: Receivable }>(`/receivables/${encodeURIComponent(id)}/assignment/double-spend-test`, { method: "POST" });
      return r.receivable;
    },
    getTransparency: () => request<Transparency>("/transparency"),
    getPricingReference: () => request<PricingReference>("/pricing/reference"),
    async requestMaturityPayment(id) {
      const r = await request<{ receivable: Receivable }>(`/receivables/${encodeURIComponent(id)}/maturity-payment`, { method: "POST" });
      return r.receivable;
    },
    verifyDocument: (sha256) => request<DocumentVerification>(`/verify/${encodeURIComponent(sha256)}`),
    runDocumentCheck: (id) => request<Receivable>(`/receivables/${encodeURIComponent(id)}/document-check`, { method: "POST" }),
    async requestRiskMemo(id, lang) {
      const r = await request<{ memo: RiskMemo }>(`/receivables/${encodeURIComponent(id)}/risk-memo`, {
        method: "POST",
        body: JSON.stringify({ lang }),
        headers: { "Content-Type": "application/json" },
      });
      return r.memo;
    },
    quote: (id, input) =>
      request<Quote>(`/receivables/${encodeURIComponent(id)}/quote`, {
        method: "POST",
        body: JSON.stringify(input),
        headers: { "Content-Type": "application/json" },
      }),
    listDistributors: () => request<{ items: Distributor[] }>("/distributors"),
    adminOverview: () => request<AdminOverview>("/admin/overview"),
    adminReceivables: () => request<{ items: AdminReceivableRow[] }>("/admin/receivables"),
    adminFunders: () => request<{ items: AdminFunderRow[] }>("/admin/funders"),
    adminDistributors: () => request<{ items: AdminDistributorRow[] }>("/admin/distributors"),
    adminRevenue: () => request<AdminRevenue>("/admin/revenue"),
    adminRisk: () => request<AdminRisk>("/admin/risk"),
    getSettings: () => request<Settings>("/admin/settings"),
    updateSettings: (patch) =>
      request<Settings>("/admin/settings", { method: "PUT", body: JSON.stringify(patch), headers: { "Content-Type": "application/json" } }),
  };
}
