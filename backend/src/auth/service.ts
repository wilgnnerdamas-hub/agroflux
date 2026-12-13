// Contas, empresas, sessões, 2FA e convites (contrato v1.4, §16). Só existe fora da demo, sobre o Postgres.
import { randomBytes } from "node:crypto";
import type { Db } from "../db/db.js";
import { quoteSchema } from "../db/migrations.js";
import { ApiError, invalidState } from "../errors.js";
import type { OrgFunderType, OrgId } from "../types.js";
import {
  decrypt,
  dummyPasswordHash,
  encrypt,
  hashPassword,
  newTotpSecret,
  otpauthUrl,
  randomToken,
  sha256,
  validatePassword,
  verifyPassword,
  verifyTotp,
} from "./crypto.js";

export type OrgKind = "distributor" | "funder" | "platform";
export type UserRole = "admin" | "member";

export interface Organization {
  id: OrgId;
  kind: OrgKind;
  name: string;
  taxId: string | null;
  funderType: OrgFunderType | null;
  createdAt: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  organizationId: OrgId;
  role: UserRole;
  mfaEnabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface Session {
  token: string;
  expiresAt: string;
  user: User;
  organization: Organization;
  mfaSetupRequired: boolean;
}

/** Quem está chamando (anexado à requisição pelo guarda de acesso). */
export interface AuthContext {
  user: User;
  organization: Organization;
  sessionHash: string;
  mfaSetupRequired: boolean;
}

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const FUNDER_TYPES: OrgFunderType[] = ["fidc", "bank", "cooperative", "other"];
const KINDS: OrgKind[] = ["distributor", "funder", "platform"];
const ROLES: UserRole[] = ["admin", "member"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString());
const newOrgId = (): OrgId => `org_${randomBytes(8).toString("hex")}`;
const newUserId = () => `usr_${randomBytes(8).toString("hex")}`;
const normEmail = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");

/** 2FA obrigatório para financiadores e para a plataforma (§16.1). */
export const requiresMfa = (kind: OrgKind) => kind === "funder" || kind === "platform";

const invalidCredentials = () => new ApiError(401, "INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
const invalidCode = () => new ApiError(401, "MFA_INVALID_CODE", "Código inválido ou vencido. Confira o app autenticador.");
const invitationInvalid = () => new ApiError(410, "INVITATION_INVALID", "Este convite não vale mais: foi usado, venceu ou foi cancelado.");
const validation = (fieldErrors: Record<string, string>) => new ApiError(422, "VALIDATION_ERROR", "Alguns campos precisam de ajuste.", fieldErrors);

type OrgRow = { id: OrgId; kind: OrgKind; name: string; tax_id: string | null; funder_type: OrgFunderType | null; created_at: Date | string };
type UserRow = {
  id: string;
  email: string;
  name: string;
  organization_id: OrgId;
  role: UserRole;
  password_hash: string;
  mfa_secret_enc: string | null;
  mfa_enabled: boolean;
  mfa_last_step: string | number | null;
  created_at: Date | string;
  last_login_at: Date | string | null;
  disabled_at: Date | string | null;
};

const toOrg = (r: OrgRow): Organization => ({ id: r.id, kind: r.kind, name: r.name, taxId: r.tax_id, funderType: r.funder_type, createdAt: iso(r.created_at)! });
const toUser = (r: UserRow): User => ({
  id: r.id,
  email: r.email,
  name: r.name,
  organizationId: r.organization_id,
  role: r.role,
  mfaEnabled: r.mfa_enabled,
  createdAt: iso(r.created_at)!,
  lastLoginAt: iso(r.last_login_at),
});

export class AuthService {
  private readonly s: string;
  // Empresas mudam pouco e são lidas em quase toda requisição: cache em memória, recarregado a cada mudança.
  private orgs = new Map<string, Organization>();

  constructor(
    private readonly db: Db,
    schema: string,
    private readonly encKey: Buffer,
    private readonly now: () => number = Date.now,
    /** Endereço do frontend, para montar o link do convite. */
    private readonly appUrl = "http://localhost:3000",
  ) {
    this.s = quoteSchema(schema);
  }

  async init() {
    await this.reloadOrganizations();
    await dummyPasswordHash();
  }

  private async reloadOrganizations() {
    const { rows } = await this.db.query<OrgRow>(`SELECT * FROM ${this.s}.organizations ORDER BY created_at`);
    this.orgs = new Map(rows.map((r) => [r.id, toOrg(r)]));
  }

  // ---------- Empresas ----------

  organization(id: string): Organization | null {
    return this.orgs.get(id) ?? null;
  }

  organizations(kind?: OrgKind): Organization[] {
    return [...this.orgs.values()].filter((o) => !kind || o.kind === kind);
  }

  async createOrganization(body: unknown, actor: AuthContext | null, meta: RequestMeta = {}): Promise<Organization> {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const e: Record<string, string> = {};
    const kind = b.kind as OrgKind;
    if (!KINDS.includes(kind)) e.kind = "Escolha distribuidora, financiador ou plataforma.";
    const name = typeof b.name === "string" ? b.name.trim() : "";
    if (name.length < 2 || name.length > 120) e.name = "Informe o nome da empresa (2 a 120 caracteres).";
    const taxId = b.taxId == null || b.taxId === "" ? null : String(b.taxId).replace(/\D/g, "");
    if (taxId !== null && taxId.length !== 14) e.taxId = "Informe o CNPJ com 14 dígitos.";
    const funderType = kind === "funder" ? (b.funderType as OrgFunderType) : null;
    if (kind === "funder" && !FUNDER_TYPES.includes(funderType!)) e.funderType = "Escolha o tipo do financiador.";
    if (Object.keys(e).length) throw validation(e);
    if (taxId && this.organizations().some((o) => o.taxId === taxId)) throw validation({ taxId: "Já existe uma empresa com este CNPJ." });

    const id = newOrgId();
    await this.db.query(`INSERT INTO ${this.s}.organizations (id, kind, name, tax_id, funder_type, created_at) VALUES ($1, $2, $3, $4, $5, $6)`, [
      id,
      kind,
      name,
      taxId,
      funderType,
      new Date(this.now()),
    ]);
    await this.reloadOrganizations();
    await this.audit("organization.created", actor, id, { kind, name }, meta);
    return this.orgs.get(id)!;
  }

  // ---------- Convites ----------

  async createInvitation(orgId: string, body: unknown, actor: AuthContext | null, meta: RequestMeta = {}) {
    const org = this.organization(orgId);
    if (!org) throw new ApiError(404, "NOT_FOUND", "Empresa não encontrada.");
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const email = normEmail(b.email);
    const role = (b.role ?? "member") as UserRole;
    const e: Record<string, string> = {};
    if (!EMAIL_RE.test(email) || email.length > 254) e.email = "Informe um e-mail válido.";
    if (!ROLES.includes(role)) e.role = "Escolha administrador ou membro.";
    if (Object.keys(e).length) throw validation(e);
    const exists = await this.db.query(`SELECT 1 FROM ${this.s}.users WHERE email = $1`, [email]);
    if (exists.rows.length) throw validation({ email: "Já existe uma conta com este e-mail." });

    const token = randomToken();
    const expiresAt = new Date(this.now() + INVITATION_TTL_MS);
    await this.db.query(
      `INSERT INTO ${this.s}.invitations (token_hash, organization_id, email, role, invited_by, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [sha256(token), org.id, email, role, actor?.user.id ?? null, new Date(this.now()), expiresAt],
    );
    await this.audit("invitation.created", actor, org.id, { email, role }, meta);
    return { invitationUrl: `${this.appUrl.replace(/\/+$/, "")}/convite/${token}`, expiresAt: expiresAt.toISOString() };
  }

  private async openInvitation(token: string) {
    const { rows } = await this.db.query<{ organization_id: string; email: string; role: UserRole; expires_at: Date | string; accepted_at: unknown; revoked_at: unknown }>(
      `SELECT organization_id, email, role, expires_at, accepted_at, revoked_at FROM ${this.s}.invitations WHERE token_hash = $1`,
      [sha256(token)],
    );
    const inv = rows[0];
    if (!inv || inv.accepted_at || inv.revoked_at || new Date(inv.expires_at).getTime() < this.now()) throw invitationInvalid();
    const org = this.organization(inv.organization_id);
    if (!org) throw invitationInvalid();
    return { inv, org };
  }

  async invitationSummary(token: string) {
    const { inv, org } = await this.openInvitation(token);
    return { email: inv.email, role: inv.role, organization: { name: org.name, kind: org.kind }, expiresAt: iso(inv.expires_at) };
  }

  async acceptInvitation(token: string, body: unknown, meta: RequestMeta = {}): Promise<Session> {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const name = typeof b.name === "string" ? b.name.trim() : "";
    const e: Record<string, string> = {};
    if (name.length < 2 || name.length > 120) e.name = "Informe seu nome (2 a 120 caracteres).";
    const pw = validatePassword(b.password);
    if (pw) e.password = pw;
    if (Object.keys(e).length) throw validation(e);

    const { org } = await this.openInvitation(token);
    const passwordHash = await hashPassword(b.password as string);
    const userId = newUserId();
    const at = new Date(this.now());
    await this.db.tx(async (q) => {
      // A trava da linha impede aceitar o mesmo convite duas vezes ao mesmo tempo.
      const { rows } = await q.query<{ email: string; role: UserRole; accepted_at: unknown }>(
        `SELECT email, role, accepted_at FROM ${this.s}.invitations WHERE token_hash = $1 FOR UPDATE`,
        [sha256(token)],
      );
      const inv = rows[0];
      if (!inv || inv.accepted_at) throw invitationInvalid();
      const taken = await q.query(`SELECT 1 FROM ${this.s}.users WHERE email = $1`, [inv.email]);
      if (taken.rows.length) throw invitationInvalid();
      await q.query(
        `INSERT INTO ${this.s}.users (id, email, name, organization_id, role, password_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [userId, inv.email, name, org.id, inv.role, passwordHash, at],
      );
      await q.query(`UPDATE ${this.s}.invitations SET accepted_at = $2 WHERE token_hash = $1`, [sha256(token), at]);
    });
    const user = await this.userById(userId);
    await this.audit("invitation.accepted", { user: user!, organization: org, sessionHash: "", mfaSetupRequired: false }, userId, {}, meta);
    return this.startSession(user!, meta);
  }

  // ---------- Login, 2FA e sessão ----------

  async login(body: unknown, meta: RequestMeta = {}): Promise<Session | { mfaRequired: true; challenge: string }> {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const email = normEmail(b.email);
    const password = typeof b.password === "string" ? b.password : "";
    if (!email || !password) throw invalidCredentials();
    await this.assertNotLocked(email);

    const row = await this.userRowByEmail(email);
    // Mesmo custo de tempo com ou sem conta.
    const ok = row && !row.disabled_at ? await verifyPassword(password, row.password_hash) : (await verifyPassword(password, await dummyPasswordHash()), false);
    if (!ok || !row) {
      await this.fail(email, "login.failed", meta);
      throw invalidCredentials();
    }
    const org = this.organization(row.organization_id);
    if (!org) throw invalidCredentials();
    if (row.mfa_enabled) {
      const challenge = randomToken();
      await this.db.query(`INSERT INTO ${this.s}.mfa_challenges (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, [
        sha256(challenge),
        row.id,
        new Date(this.now() + CHALLENGE_TTL_MS),
      ]);
      return { mfaRequired: true, challenge };
    }
    await this.clearFailures(email);
    return this.startSession(toUser(row), meta);
  }

  async verifyMfa(body: unknown, meta: RequestMeta = {}): Promise<Session> {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const challenge = typeof b.challenge === "string" ? b.challenge : "";
    const code = typeof b.code === "string" ? b.code.trim() : "";
    const { rows } = await this.db.query<{ user_id: string; expires_at: Date | string; used_at: unknown }>(
      `SELECT user_id, expires_at, used_at FROM ${this.s}.mfa_challenges WHERE token_hash = $1`,
      [sha256(challenge)],
    );
    const ch = rows[0];
    if (!ch || ch.used_at || new Date(ch.expires_at).getTime() < this.now()) throw invalidCode();
    const row = await this.userRowById(ch.user_id);
    if (!row || row.disabled_at || !row.mfa_enabled || !row.mfa_secret_enc) throw invalidCode();
    await this.assertNotLocked(row.email);
    const step = await this.acceptCode(row, code);
    if (step === null) {
      await this.fail(row.email, "mfa.failed", meta);
      throw invalidCode();
    }
    await this.db.query(`UPDATE ${this.s}.mfa_challenges SET used_at = $2 WHERE token_hash = $1`, [sha256(challenge), new Date(this.now())]);
    await this.clearFailures(row.email);
    return this.startSession(toUser({ ...row }), meta);
  }

  async setupMfa(ctx: AuthContext) {
    const row = await this.userRowById(ctx.user.id);
    if (!row) throw new ApiError(401, "UNAUTHENTICATED", "Sessão inválida.");
    if (row.mfa_enabled) throw invalidState("O 2FA já está ativo nesta conta.");
    const secret = newTotpSecret();
    await this.db.query(`UPDATE ${this.s}.users SET mfa_secret_enc = $2 WHERE id = $1`, [row.id, encrypt(this.encKey, secret)]);
    return { secret, otpauthUrl: otpauthUrl(secret, row.email) };
  }

  async enableMfa(ctx: AuthContext, body: unknown, meta: RequestMeta = {}) {
    const code = typeof (body as { code?: unknown })?.code === "string" ? (body as { code: string }).code.trim() : "";
    const row = await this.userRowById(ctx.user.id);
    if (!row?.mfa_secret_enc) throw invalidState("Gere o código QR antes de ativar o 2FA.");
    if (row.mfa_enabled) throw invalidState("O 2FA já está ativo nesta conta.");
    await this.assertNotLocked(row.email);
    const step = await this.acceptCode(row, code);
    if (step === null) {
      await this.fail(row.email, "mfa.failed", meta);
      throw invalidCode();
    }
    await this.db.query(`UPDATE ${this.s}.users SET mfa_enabled = true WHERE id = $1`, [row.id]);
    await this.audit("mfa.enabled", ctx, row.id, {}, meta);
    const user = (await this.userById(row.id))!;
    return { user, organization: ctx.organization, mfaSetupRequired: false };
  }

  // Confere o código e grava o passo aceito (um código não vale duas vezes).
  private async acceptCode(row: UserRow, code: string): Promise<number | null> {
    const secret = decrypt(this.encKey, row.mfa_secret_enc!);
    const last = row.mfa_last_step === null ? null : Number(row.mfa_last_step);
    const step = verifyTotp(secret, code, this.now(), last);
    if (step === null) return null;
    const { rows } = await this.db.query(
      `UPDATE ${this.s}.users SET mfa_last_step = $2 WHERE id = $1 AND (mfa_last_step IS NULL OR mfa_last_step < $2) RETURNING id`,
      [row.id, step],
    );
    return rows.length ? step : null;
  }

  private async startSession(user: User, meta: RequestMeta): Promise<Session> {
    const org = this.organization(user.organizationId)!;
    const token = randomToken();
    const at = new Date(this.now());
    const expiresAt = new Date(this.now() + SESSION_TTL_MS);
    await this.db.query(
      `INSERT INTO ${this.s}.sessions (token_hash, user_id, created_at, expires_at, ip, user_agent) VALUES ($1, $2, $3, $4, $5, $6)`,
      [sha256(token), user.id, at, expiresAt, meta.ip ?? null, meta.userAgent?.slice(0, 300) ?? null],
    );
    await this.db.query(`UPDATE ${this.s}.users SET last_login_at = $2 WHERE id = $1`, [user.id, at]);
    const ctx: AuthContext = { user, organization: org, sessionHash: sha256(token), mfaSetupRequired: requiresMfa(org.kind) && !user.mfaEnabled };
    await this.audit("session.started", ctx, user.id, {}, meta);
    return { token, expiresAt: expiresAt.toISOString(), user: { ...user, lastLoginAt: at.toISOString() }, organization: org, mfaSetupRequired: ctx.mfaSetupRequired };
  }

  /** Resolve o token do cabeçalho. null se ausente, vencido, revogado ou de usuário desativado. */
  async resolve(token: string): Promise<AuthContext | null> {
    if (!token || token.length > 200) return null;
    const hash = sha256(token);
    const { rows } = await this.db.query<UserRow & { expires_at: Date | string; revoked_at: unknown }>(
      `SELECT u.*, s.expires_at, s.revoked_at FROM ${this.s}.sessions s JOIN ${this.s}.users u ON u.id = s.user_id WHERE s.token_hash = $1`,
      [hash],
    );
    const r = rows[0];
    if (!r || r.revoked_at || r.disabled_at || new Date(r.expires_at).getTime() <= this.now()) return null;
    const org = this.organization(r.organization_id);
    if (!org) return null;
    const user = toUser(r);
    return { user, organization: org, sessionHash: hash, mfaSetupRequired: requiresMfa(org.kind) && !user.mfaEnabled };
  }

  async logout(ctx: AuthContext, meta: RequestMeta = {}) {
    await this.db.query(`UPDATE ${this.s}.sessions SET revoked_at = $2 WHERE token_hash = $1 AND revoked_at IS NULL`, [ctx.sessionHash, new Date(this.now())]);
    await this.audit("session.ended", ctx, ctx.user.id, {}, meta);
  }

  async changePassword(ctx: AuthContext, body: unknown, meta: RequestMeta = {}) {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const row = await this.userRowById(ctx.user.id);
    if (!row) throw new ApiError(401, "UNAUTHENTICATED", "Sessão inválida.");
    await this.assertNotLocked(row.email);
    if (typeof b.currentPassword !== "string" || !(await verifyPassword(b.currentPassword, row.password_hash))) {
      await this.fail(row.email, "password.change_failed", meta);
      throw validation({ currentPassword: "Senha atual incorreta." });
    }
    const pw = validatePassword(b.newPassword);
    if (pw) throw validation({ newPassword: pw });
    await this.db.tx(async (q) => {
      await q.query(`UPDATE ${this.s}.users SET password_hash = $2 WHERE id = $1`, [row.id, await hashPassword(b.newPassword as string)]);
      // As outras sessões caem; a atual continua.
      await q.query(`UPDATE ${this.s}.sessions SET revoked_at = $3 WHERE user_id = $1 AND token_hash <> $2 AND revoked_at IS NULL`, [
        row.id,
        ctx.sessionHash,
        new Date(this.now()),
      ]);
    });
    await this.audit("password.changed", ctx, row.id, {}, meta);
  }

  /**
   * Primeiro acesso sem linha de comando (BOOTSTRAP_ADMIN_EMAIL): enquanto a AgroFlux não tem nenhum usuário, cria a
   * empresa da plataforma (se faltar) e um convite de administrador. Depois do primeiro aceite, não faz mais nada.
   */
  async bootstrapPlatformAdmin(email: string): Promise<{ invitationUrl: string; expiresAt: string } | null> {
    const platform = this.organizations("platform")[0] ?? (await this.createOrganization({ kind: "platform", name: "AgroFlux" }, null));
    const { rows } = await this.db.query<{ c: number | string }>(`SELECT count(*) AS c FROM ${this.s}.users WHERE organization_id = $1`, [platform.id]);
    if (Number(rows[0].c) > 0) return null;
    return this.createInvitation(platform.id, { email, role: "admin" }, null, { ip: "bootstrap" });
  }

  async listUsers(orgId: string): Promise<User[]> {
    const { rows } = await this.db.query<UserRow>(`SELECT * FROM ${this.s}.users WHERE organization_id = $1 ORDER BY created_at`, [orgId]);
    return rows.map(toUser);
  }

  // ---------- Bloqueio por tentativas ----------

  private async assertNotLocked(email: string) {
    const { rows } = await this.db.query<{ c: number | string }>(`SELECT count(*) AS c FROM ${this.s}.auth_failures WHERE email = $1 AND at > $2`, [
      email,
      new Date(this.now() - FAILURE_WINDOW_MS),
    ]);
    if (Number(rows[0].c) >= MAX_FAILURES) {
      throw new ApiError(429, "TOO_MANY_ATTEMPTS", "Muitas tentativas. Aguarde 15 minutos e tente de novo.");
    }
  }

  private async fail(email: string, action: string, meta: RequestMeta) {
    await this.db.query(`INSERT INTO ${this.s}.auth_failures (email, at) VALUES ($1, $2)`, [email, new Date(this.now())]);
    await this.audit(action, null, null, { email }, meta);
  }

  private async clearFailures(email: string) {
    await this.db.query(`DELETE FROM ${this.s}.auth_failures WHERE email = $1`, [email]);
  }

  // ---------- Auditoria ----------

  async audit(action: string, ctx: AuthContext | null, target: string | null, data: Record<string, unknown> = {}, meta: RequestMeta = {}) {
    await this.db.query(
      `INSERT INTO ${this.s}.audit_log (at, user_id, organization_id, action, target, ip, data) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [new Date(this.now()), ctx?.user.id ?? null, ctx?.organization.id ?? null, action, target, meta.ip ?? null, JSON.stringify(data)],
    );
  }

  // ---------- Leitura ----------

  private async userRowByEmail(email: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<UserRow>(`SELECT * FROM ${this.s}.users WHERE email = $1`, [email]);
    return rows[0] ?? null;
  }

  private async userRowById(id: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<UserRow>(`SELECT * FROM ${this.s}.users WHERE id = $1`, [id]);
    return rows[0] ?? null;
  }

  async userById(id: string): Promise<User | null> {
    const r = await this.userRowById(id);
    return r ? toUser(r) : null;
  }
}
