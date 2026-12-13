// Contrato v1.4 (§16): contas, sessão, 2FA, empresas e permissões fora da demo. Postgres via PGlite.
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { totpCode, totpStep } from "../src/auth/crypto.js";
import { loadConfig } from "../src/config.js";
import { wrapPglite, type Db } from "../src/db/db.js";
import { fixedCdi } from "../src/pricing/cdi.js";
import { Store } from "../src/store.js";
import { fakeChain, form, PUBLISH_BODY, testAccessKey, TODAY, uniquePdf, validInput } from "./helpers.js";

let pglite: PGlite;
let db: Db;
beforeAll(async () => {
  pglite = await PGlite.create();
  db = { ...wrapPglite(pglite), close: async () => {} };
}, 120_000);
afterAll(async () => {
  await pglite?.close();
});

const ENV = {
  APP_ENV: "staging",
  FRONTEND_ORIGIN: "https://app.agroflux.test",
  DATABASE_URL: "postgres://nao-usado",
  AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
  CLIMATE_SOURCE: "off",
};

async function makeProduct() {
  const schema = `p_${randomBytes(5).toString("hex")}`;
  const clock = { now: Date.parse("2026-12-12T12:00:00Z") };
  const store = await Store.openPostgres(db, { schema });
  const config = loadConfig({ ...ENV, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "agroflux-prod-")) });
  const built = await buildApp({ config, chain: fakeChain(), store, db, dbSchema: schema, cdiProvider: fixedCdi(1490), today: () => TODAY, authNow: () => clock.now });
  const auth = built.auth!;
  const { app } = built;

  const call = async (method: string, url: string, token?: string, payload?: unknown) => {
    const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: token ? { authorization: `Bearer ${token}` } : {}, payload: payload as never });
    return { status: res.statusCode, body: res.body ? (res.headers["content-type"]?.toString().includes("json") ? res.json() : res.body) : null };
  };
  const tokenOf = (invitationUrl: string) => invitationUrl.split("/convite/")[1];
  const code = (secret: string, offset = 0) => totpCode(secret, totpStep(clock.now) + offset);

  // Convida, aceita e (quando exigido) ativa o 2FA. Devolve o token da sessão e o segredo TOTP.
  async function member(orgId: string, email: string, role: "admin" | "member" = "admin") {
    const inv = await auth.createInvitation(orgId, { email, role }, null);
    const session = (await call("POST", `/auth/invitations/${tokenOf(inv.invitationUrl)}/accept`, undefined, { name: "Pessoa Teste", password: "senha-forte-1234" })).body;
    let secret: string | null = null;
    if (session.mfaSetupRequired) {
      secret = (await call("POST", "/auth/mfa/setup", session.token)).body.secret;
      expect((await call("POST", "/auth/mfa/enable", session.token, { code: code(secret!) })).status).toBe(200);
      clock.now += 30_000; // o próximo código precisa ser de outro passo
    }
    return { token: session.token as string, secret, email };
  }

  const platform = await auth.createOrganization({ kind: "platform", name: "AgroFlux" }, null);
  const dstA = await auth.createOrganization({ kind: "distributor", name: "Agro Insumos A", taxId: "11222333000181" }, null);
  const dstB = await auth.createOrganization({ kind: "distributor", name: "Agro Insumos B" }, null);
  const fndA = await auth.createOrganization({ kind: "funder", name: "Fundo Alfa", funderType: "fidc" }, null);
  const fndB = await auth.createOrganization({ kind: "funder", name: "Banco Beta", funderType: "bank" }, null);

  async function createReceivable(token: string, extra: Record<string, unknown> = {}) {
    const res = await app.inject({ method: "POST", url: "/api/v1/receivables", headers: { authorization: `Bearer ${token}` }, payload: form({ ...validInput(), invoice: { accessKey: testAccessKey(), installment: 1 }, ...extra }, uniquePdf()) });
    return { status: res.statusCode, body: res.json() };
  }

  // Cadastro → registro → aceite do sacado → publicação, como a distribuidora.
  async function published(token: string) {
    const { body: r } = await createReceivable(token);
    await call("POST", `/receivables/${r.id}/register`, token);
    await built.registrar.settle();
    const link = (await call("POST", `/receivables/${r.id}/debtor-confirmation`, token)).body;
    expect((await call("POST", `/confirmations/${link.token}/confirm`)).status).toBe(202);
    await built.confirmations.settle();
    expect((await call("POST", `/receivables/${r.id}/publish`, token, PUBLISH_BODY)).status).toBe(202);
    await built.listings.settle();
    return r.id as string;
  }

  return { built, auth, app, call, clock, code, member, platform, dstA, dstB, fndA, fndB, createReceivable, published, schema };
}

describe("contas e sessão (§16.1–16.2)", () => {
  it("rotas protegidas exigem sessão; as públicas continuam abertas", async () => {
    const p = await makeProduct();
    expect((await p.call("GET", "/health")).status).toBe(200);
    expect((await p.call("GET", "/terms")).status).toBe(200);
    const res = await p.call("GET", "/receivables");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect((await p.call("GET", "/receivables", "token-inventado")).status).toBe(401);
    expect((await p.call("GET", "/admin/settings")).status).toBe(401);
    expect((await p.call("PUT", "/admin/settings", undefined, {})).status).toBe(401);
  });

  it("/demo/reset não existe fora da demo", async () => {
    const p = await makeProduct();
    const admin = await p.member(p.platform.id, "ops@agroflux.test");
    expect((await p.call("POST", "/demo/reset", admin.token)).status).toBe(404);
  });

  it("login com senha; credencial errada tem a mesma resposta para e-mail inexistente; bloqueio após 5 falhas", async () => {
    const p = await makeProduct();
    await p.member(p.dstA.id, "ana@dista.test");
    const ok = await p.call("POST", "/auth/login", undefined, { email: "ANA@dista.test ", password: "senha-forte-1234" });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ user: { email: "ana@dista.test", organizationId: p.dstA.id }, organization: { kind: "distributor" }, mfaSetupRequired: false });
    expect(ok.body.user).not.toHaveProperty("passwordHash");

    const wrong = await p.call("POST", "/auth/login", undefined, { email: "ana@dista.test", password: "errada-errada-1" });
    const ghost = await p.call("POST", "/auth/login", undefined, { email: "ninguem@x.test", password: "errada-errada-1" });
    expect(wrong.status).toBe(401);
    expect(ghost.body.error).toEqual(wrong.body.error);

    for (let i = 0; i < 4; i++) await p.call("POST", "/auth/login", undefined, { email: "ana@dista.test", password: "errada-errada-1" });
    const locked = await p.call("POST", "/auth/login", undefined, { email: "ana@dista.test", password: "senha-forte-1234" });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe("TOO_MANY_ATTEMPTS");
    p.clock.now += 16 * 60_000;
    expect((await p.call("POST", "/auth/login", undefined, { email: "ana@dista.test", password: "senha-forte-1234" })).status).toBe(200);
  });

  it("sessão vence em 12 h e o logout revoga na hora", async () => {
    const p = await makeProduct();
    const a = await p.member(p.dstA.id, "ana@dista.test");
    expect((await p.call("GET", "/auth/me", a.token)).status).toBe(200);
    expect((await p.call("POST", "/auth/logout", a.token)).status).toBe(204);
    expect((await p.call("GET", "/auth/me", a.token)).status).toBe(401);

    const s = (await p.call("POST", "/auth/login", undefined, { email: a.email, password: "senha-forte-1234" })).body;
    p.clock.now += 12 * 60 * 60_000 + 1;
    expect((await p.call("GET", "/auth/me", s.token)).status).toBe(401);
  });

  it("2FA obrigatório para financiador e plataforma: sem ativar, só /auth/*; depois, login pede o código", async () => {
    const p = await makeProduct();
    const inv = await p.auth.createInvitation(p.fndA.id, { email: "gestor@alfa.test", role: "admin" }, null);
    const s = (await p.call("POST", `/auth/invitations/${inv.invitationUrl.split("/convite/")[1]}/accept`, undefined, { name: "Gestor", password: "senha-forte-1234" })).body;
    expect(s.mfaSetupRequired).toBe(true);
    const blocked = await p.call("GET", "/marketplace", s.token);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.details).toEqual({ mfaSetupRequired: true });

    const { secret, otpauthUrl } = (await p.call("POST", "/auth/mfa/setup", s.token)).body;
    expect(otpauthUrl).toContain("issuer=AgroFlux");
    expect((await p.call("POST", "/auth/mfa/enable", s.token, { code: "000000" })).body.error.code).toBe("MFA_INVALID_CODE");
    expect((await p.call("POST", "/auth/mfa/enable", s.token, { code: p.code(secret) })).status).toBe(200);
    expect((await p.call("GET", "/marketplace", s.token)).status).toBe(200);

    // O segredo fica cifrado no banco.
    const row = (await db.query<{ mfa_secret_enc: string }>(`SELECT mfa_secret_enc FROM "${p.schema}".users WHERE email = 'gestor@alfa.test'`)).rows[0];
    expect(row.mfa_secret_enc).not.toContain(secret);

    p.clock.now += 30_000;
    const step1 = (await p.call("POST", "/auth/login", undefined, { email: "gestor@alfa.test", password: "senha-forte-1234" })).body;
    expect(step1).toEqual({ mfaRequired: true, challenge: expect.any(String) });
    const used = p.code(secret);
    const session = await p.call("POST", "/auth/mfa/verify", undefined, { challenge: step1.challenge, code: used });
    expect(session.status).toBe(200);
    expect(session.body.mfaSetupRequired).toBe(false);
    // O mesmo código não vale duas vezes, nem o desafio.
    const again = (await p.call("POST", "/auth/login", undefined, { email: "gestor@alfa.test", password: "senha-forte-1234" })).body;
    expect((await p.call("POST", "/auth/mfa/verify", undefined, { challenge: again.challenge, code: used })).status).toBe(401);
    expect((await p.call("POST", "/auth/mfa/verify", undefined, { challenge: step1.challenge, code: p.code(secret, 1) })).status).toBe(401);
  });

  it("convite: uso único, e-mail único, senha forte; trocar a senha derruba as outras sessões", async () => {
    const p = await makeProduct();
    const inv = await p.auth.createInvitation(p.dstA.id, { email: "bia@dista.test", role: "member" }, null);
    const t = inv.invitationUrl.split("/convite/")[1];
    expect(inv.invitationUrl.startsWith("https://app.agroflux.test/convite/")).toBe(true);
    expect((await p.call("GET", `/auth/invitations/${t}`)).body).toMatchObject({ email: "bia@dista.test", organization: { name: "Agro Insumos A" } });
    expect((await p.call("POST", `/auth/invitations/${t}/accept`, undefined, { name: "Bia", password: "curta" })).status).toBe(422);
    const s1 = (await p.call("POST", `/auth/invitations/${t}/accept`, undefined, { name: "Bia", password: "senha-forte-1234" })).body;
    expect((await p.call("POST", `/auth/invitations/${t}/accept`, undefined, { name: "Bia", password: "senha-forte-1234" })).body.error.code).toBe("INVITATION_INVALID");
    await expect(p.auth.createInvitation(p.dstB.id, { email: "bia@dista.test" }, null)).rejects.toMatchObject({ status: 422 });

    const s2 = (await p.call("POST", "/auth/login", undefined, { email: "bia@dista.test", password: "senha-forte-1234" })).body;
    expect((await p.call("POST", "/auth/password", s1.token, { currentPassword: "senha-forte-1234", newPassword: "outra-senha-forte-99" })).status).toBe(204);
    expect((await p.call("GET", "/auth/me", s1.token)).status).toBe(200);
    expect((await p.call("GET", "/auth/me", s2.token)).status).toBe(401);
  });

  it("BOOTSTRAP_ADMIN_EMAIL: convida o primeiro admin da AgroFlux só enquanto a plataforma não tem usuário", async () => {
    const p = await makeProduct();
    const first = await p.auth.bootstrapPlatformAdmin("dona@agroflux.test");
    expect(first?.invitationUrl).toContain("/convite/");
    await p.call("POST", `/auth/invitations/${first!.invitationUrl.split("/convite/")[1]}/accept`, undefined, { name: "Dona", password: "senha-forte-1234" });
    expect(await p.auth.bootstrapPlatformAdmin("dona@agroflux.test")).toBeNull();
    expect(p.auth.organizations("platform")).toHaveLength(1);
  });

  it("convite vencido não vale", async () => {
    const p = await makeProduct();
    const inv = await p.auth.createInvitation(p.dstA.id, { email: "c@dista.test" }, null);
    p.clock.now += 8 * 24 * 60 * 60_000;
    expect((await p.call("GET", `/auth/invitations/${inv.invitationUrl.split("/convite/")[1]}`)).status).toBe(410);
  });
});

describe("empresas e permissões (§16.3)", () => {
  it("a distribuidora vê só os seus recebíveis; a empresa vem da sessão; outra empresa recebe 404", async () => {
    const p = await makeProduct();
    const a = await p.member(p.dstA.id, "ana@dista.test");
    const b = await p.member(p.dstB.id, "beto@distb.test");
    const f = await p.member(p.fndA.id, "gestor@alfa.test");
    const ops = await p.member(p.platform.id, "ops@agroflux.test");

    // distributorId do cliente é ignorado.
    const created = await p.createReceivable(a.token, { distributorId: "dst_b" });
    expect(created.status).toBe(201);
    expect(created.body.distributor).toEqual({ id: p.dstA.id, name: "Agro Insumos A" });
    const id = created.body.id;

    expect((await p.call("GET", `/receivables/${id}`, a.token)).status).toBe(200);
    expect((await p.call("GET", `/receivables/${id}`, b.token)).status).toBe(404);
    expect((await p.call("POST", `/receivables/${id}/register`, b.token)).status).toBe(404);
    expect((await p.call("GET", `/receivables/${id}`, f.token)).status).toBe(404); // ainda não publicado
    expect((await p.call("GET", `/receivables/${id}`, ops.token)).status).toBe(200);

    expect((await p.call("GET", "/receivables", a.token)).body.items).toHaveLength(1);
    expect((await p.call("GET", `/receivables?distributorId=${p.dstA.id}`, b.token)).body.items).toHaveLength(0);
    expect((await p.call("GET", "/receivables", f.token)).status).toBe(403);
    expect((await p.call("POST", "/receivables", f.token)).status).toBe(403);
  });

  it("publicação sem financiadores simulados; o financiador propõe em nome da própria empresa e vê só a própria proposta", async () => {
    const p = await makeProduct();
    const a = await p.member(p.dstA.id, "ana@dista.test");
    const alfa = await p.member(p.fndA.id, "gestor@alfa.test");
    const beta = await p.member(p.fndB.id, "gestor@beta.test");
    const id = await p.published(a.token);

    expect((await p.call("GET", `/receivables/${id}/offers`, a.token)).body.items).toEqual([]);
    const market = (await p.call("GET", "/marketplace", alfa.token)).body;
    expect(market.items.map((i: { receivable: { id: string } }) => i.receivable.id)).toEqual([id]);

    const body = { spreadBps: 600, feesCents: 10_000 };
    expect((await p.call("POST", `/receivables/${id}/offers`, alfa.token, { ...body, funderId: p.fndB.id })).status).toBe(422);
    const sent = await p.call("POST", `/receivables/${id}/offers`, alfa.token, body);
    expect(sent.status).toBe(201);
    expect(sent.body.offer.funder).toEqual({ id: p.fndA.id, name: "Fundo Alfa", type: "fidc" });
    const bank = await p.call("POST", `/receivables/${id}/offers`, beta.token, body);
    // Banco: IOF na proposta (regra do tipo "bank").
    expect(bank.body.offer.iofCents).toBeGreaterThan(0);
    expect(sent.body.offer.iofCents ?? 0).toBe(0);

    expect((await p.call("GET", `/receivables/${id}/offers`, a.token)).body.items).toHaveLength(2);
    const mine = (await p.call("GET", `/receivables/${id}/offers`, beta.token)).body.items;
    expect(mine.map((o: { funder: { id: string } }) => o.funder.id)).toEqual([p.fndB.id]);

    // A distribuidora aceita a do Alfa; o recebível sai da vitrine, mas os dois financiadores que propuseram ainda o veem.
    expect((await p.call("POST", `/receivables/${id}/offers/${sent.body.offer.id}/select`, alfa.token)).status).toBe(403);
    expect((await p.call("POST", `/receivables/${id}/offers/${sent.body.offer.id}/select`, a.token)).status).toBe(200);
    expect((await p.call("GET", `/receivables/${id}`, alfa.token)).status).toBe(200);
    expect((await p.call("GET", "/marketplace", alfa.token)).body.items).toEqual([]);

    // Carteira: só a própria.
    expect((await p.call("GET", `/funders/${p.fndA.id}/portfolio`, alfa.token)).status).toBe(200);
    expect((await p.call("GET", `/funders/${p.fndA.id}/portfolio`, beta.token)).status).toBe(404);
  });

  it("painel e configurações só para admin da plataforma, com trilha de auditoria", async () => {
    const p = await makeProduct();
    const a = await p.member(p.dstA.id, "ana@dista.test");
    const ops = await p.member(p.platform.id, "ops@agroflux.test");
    const viewer = await p.member(p.platform.id, "leitura@agroflux.test", "member");

    expect((await p.call("GET", "/admin/overview", a.token)).status).toBe(403);
    expect((await p.call("PUT", "/admin/settings", a.token, { platformFeeBps: 1 })).status).toBe(403);
    expect((await p.call("PUT", "/admin/settings", viewer.token, { platformFeeBps: 1 })).status).toBe(403);
    expect((await p.call("PUT", "/admin/settings", ops.token, { platformFeeBps: 60 })).status).toBe(200);

    const funders = (await p.call("GET", "/admin/funders", ops.token)).body.items;
    expect(funders.map((f: { name: string }) => f.name).sort()).toEqual(["Banco Beta", "Fundo Alfa"]);

    const created = await p.call("POST", "/admin/organizations", ops.token, { kind: "funder", name: "Coop Gama", funderType: "cooperative" });
    expect(created.status).toBe(201);
    expect((await p.call("POST", "/admin/organizations", ops.token, { kind: "funder", name: "Sem tipo" })).status).toBe(422);
    const inv = await p.call("POST", `/admin/organizations/${created.body.id}/invitations`, ops.token, { email: "gama@coop.test", role: "admin" });
    expect(inv.status).toBe(201);

    const log = (await db.query<{ action: string }>(`SELECT action FROM "${p.schema}".audit_log ORDER BY id`)).rows.map((r) => r.action);
    expect(log).toEqual(expect.arrayContaining(["settings.updated", "organization.created", "invitation.created", "session.started", "mfa.enabled"]));
  });

  it("admin da empresa convida colegas; membro não; sem rotas da cessão", async () => {
    const p = await makeProduct();
    const a = await p.member(p.dstA.id, "ana@dista.test");
    const m = await p.member(p.dstA.id, "membro@dista.test", "member");
    const inv = await p.call("POST", "/organization/invitations", a.token, { email: "novo@dista.test", role: "member" });
    expect(inv.status).toBe(201);
    expect((await p.call("POST", "/organization/invitations", m.token, { email: "x@dista.test" })).status).toBe(403);
    expect((await p.call("GET", "/organization/users", a.token)).body.items).toHaveLength(2);

    const { body: r } = await p.createReceivable(a.token);
    // Cessão desligada fora da demo (G8): as rotas da função B nem existem.
    expect((await p.call("POST", `/receivables/${r.id}/assignment`, a.token)).status).toBe(404);
    expect((await p.call("POST", `/receivables/${r.id}/maturity-payment`, a.token)).status).toBe(404);
  });
});
