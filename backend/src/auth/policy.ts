// Política de acesso fora da demo (contrato v1.4, §16.3). Um lugar só, para revisar e auditar.
// Rota que não está na tabela é NEGADA (403): uma rota nova precisa entrar aqui de propósito.
import type { Store } from "../store.js";
import type { Receivable } from "../types.js";
import type { AuthContext, OrgKind } from "./service.js";

export type Visibility = "own" | "funder_view";

export interface Rule {
  /** Sem sessão. */
  public?: true;
  /** Tipos de empresa que podem chamar. */
  kinds?: OrgKind[];
  /** Exige `role: admin` (da empresa; para a plataforma, admin da AgroFlux). */
  admin?: true;
  /** Rota com `:id` de recebível: confere se a empresa enxerga aquele recebível (senão 404). */
  receivable?: true;
  /** Permitida mesmo com o 2FA pendente de ativação. */
  duringMfaSetup?: true;
}

const D: OrgKind = "distributor";
const F: OrgKind = "funder";
const P: OrgKind = "platform";

export const POLICY: Record<string, Rule> = {
  // Público
  "GET /health": { public: true },
  "GET /terms": { public: true },
  "GET /verify/:sha256": { public: true },
  "GET /transparency": { public: true },
  "GET /confirmations/:token": { public: true },
  "POST /confirmations/:token/confirm": { public: true },
  "POST /confirmations/:token/decline": { public: true },

  // Contas (§16.2)
  "POST /auth/login": { public: true },
  "POST /auth/mfa/verify": { public: true },
  "GET /auth/invitations/:token": { public: true },
  "POST /auth/invitations/:token/accept": { public: true },
  "GET /auth/me": { kinds: [D, F, P], duringMfaSetup: true },
  "POST /auth/mfa/setup": { kinds: [D, F, P], duringMfaSetup: true },
  "POST /auth/mfa/enable": { kinds: [D, F, P], duringMfaSetup: true },
  "POST /auth/logout": { kinds: [D, F, P], duringMfaSetup: true },
  "POST /auth/password": { kinds: [D, F, P] },
  "GET /organization/users": { kinds: [D, F, P], admin: true },
  "POST /organization/invitations": { kinds: [D, F, P], admin: true },
  "GET /admin/organizations": { kinds: [P], admin: true },
  "POST /admin/organizations": { kinds: [P], admin: true },
  "POST /admin/organizations/:id/invitations": { kinds: [P], admin: true },

  // Recebíveis
  "GET /receivables": { kinds: [D, P] },
  "POST /receivables": { kinds: [D] },
  "GET /receivables/:id": { kinds: [D, F, P], receivable: true },
  "GET /receivables/:id/verification": { kinds: [D, F, P], receivable: true },
  "POST /receivables/:id/risk-memo": { kinds: [D, F, P], receivable: true },
  "POST /receivables/:id/register": { kinds: [D], receivable: true },
  "POST /receivables/:id/document-check": { kinds: [D], receivable: true },
  "POST /receivables/:id/debtor-confirmation": { kinds: [D], receivable: true },
  "POST /receivables/:id/debtor-confirmation/register": { kinds: [D], receivable: true },
  "POST /receivables/:id/publish": { kinds: [D], receivable: true },
  "POST /receivables/:id/publish/register": { kinds: [D], receivable: true },
  "POST /receivables/:id/offers/:offerId/select": { kinds: [D], receivable: true },
  "POST /receivables/:id/assignment": { kinds: [D], receivable: true },
  "GET /receivables/:id/offers": { kinds: [D, F, P], receivable: true },
  "POST /receivables/:id/offers": { kinds: [F], receivable: true },
  "POST /receivables/:id/quote": { kinds: [F], receivable: true },
  // Simulações: só a operação AgroFlux.
  "POST /receivables/:id/maturity-payment": { kinds: [P], admin: true, receivable: true },
  "POST /receivables/:id/assignment/double-spend-test": { kinds: [P], admin: true, receivable: true },

  // Financiador e cadastros
  "GET /marketplace": { kinds: [F, P] },
  "GET /funders/:id/portfolio": { kinds: [F, P] },
  "GET /funders": { kinds: [D, F, P] },
  "GET /distributors": { kinds: [D, F, P] },
  "GET /pricing/reference": { kinds: [D, F, P] },

  // Administração AgroFlux (inclui PUT /admin/settings)
  "GET /admin/overview": { kinds: [P], admin: true },
  "GET /admin/receivables": { kinds: [P], admin: true },
  "GET /admin/funders": { kinds: [P], admin: true },
  "GET /admin/distributors": { kinds: [P], admin: true },
  "GET /admin/revenue": { kinds: [P], admin: true },
  "GET /admin/risk": { kinds: [P], admin: true },
  "GET /admin/settings": { kinds: [P], admin: true },
  "PUT /admin/settings": { kinds: [P], admin: true },
};

const VISIBLE_TO_FUNDERS: Receivable["status"][] = ["published", "offer_selected", "assignment_pending", "assigned", "assignment_failed"];

/** Se a empresa da sessão enxerga o recebível. */
export function canSee(ctx: AuthContext, r: Receivable, store: Store): boolean {
  const org = ctx.organization;
  if (org.kind === "platform") return true;
  if (org.kind === "distributor") return r.distributor.id === org.id;
  // Financiador: publicados (para analisar e propor), ou em que ele já propôs ou comprou.
  if (r.status === "published") return true;
  if (r.assignment.funderId === org.id) return true;
  return VISIBLE_TO_FUNDERS.includes(r.status) && (store.getOffers(r.id) ?? []).some((o) => o.funder.id === org.id);
}
