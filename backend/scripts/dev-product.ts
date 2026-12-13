// Backend em modo produto (APP_ENV=staging, contrato §16) só para desenvolvimento local, sem Docker:
// Postgres em memória (PGlite), registro on-chain SIMULADO (assinaturas de teste, sem Solana) e dados de teste.
// Uso: npm run dev:product  →  API em http://localhost:4000/api/v1 (frontend com NEXT_PUBLIC_APP_ENV=staging).
// Tudo some ao encerrar. Nunca use em servidor: não há persistência nem cadeia real.
// Contas e senha de teste: scripts/dev-accounts.ts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { buildApp } from "../src/app.js";
import { encrypt, parseEncryptionKey, totpCode, totpStep } from "../src/auth/crypto.js";
import { loadConfig } from "../src/config.js";
import { wrapPglite } from "../src/db/db.js";
import { fakeChain, form, testAccessKey, uniquePdf } from "../tests/helpers.js";
import { DEV_PASSWORD, DEV_TOTP_SECRET } from "./dev-accounts.js";


const FRONT = process.env.DEV_FRONTEND_ORIGIN ?? "http://localhost:3000";
const PORT = Number(process.env.PORT ?? 4000);

const db = wrapPglite(await PGlite.create());
const encKey = randomBytes(32).toString("base64");
const config = loadConfig({
  APP_ENV: "staging",
  FRONTEND_ORIGIN: "https://placeholder.invalid", // a validação de produto exige https; trocado abaixo para o localhost
  DATABASE_URL: "postgres://pglite-em-memoria",
  AUTH_ENCRYPTION_KEY: encKey,
  CLIMATE_SOURCE: "off",
  CDI_SOURCE: "manual",
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "agroflux-devprod-")),
});
(config as { frontendOrigins: string[] }).frontendOrigins = [FRONT];

const built = await buildApp({ config, chain: fakeChain(), db });
const { app, auth } = built;

type Res = { status: number; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(method: string, url: string, token?: string, payload?: unknown): Promise<Res> {
  const res = await app.inject({ method: method as "GET", url: `/api/v1${url}`, headers: token ? { authorization: `Bearer ${token}` } : {}, payload: payload as never });
  const body = res.body ? res.json() : null;
  if (res.statusCode >= 400) throw new Error(`${method} ${url} → ${res.statusCode}: ${res.body}`);
  return { status: res.statusCode, body };
}

// Cria a pessoa pelo convite; financiador e AgroFlux ativam o 2FA e ficam com a chave fixa de teste.
async function member(orgId: string, email: string, name: string): Promise<string> {
  const inv = await auth!.createInvitation(orgId, { email, role: "admin" }, null, { ip: "dev" });
  const s = (await call("POST", `/auth/invitations/${inv.invitationUrl.split("/convite/")[1]}/accept`, undefined, { name, password: DEV_PASSWORD })).body;
  if (s.mfaSetupRequired) {
    const { secret } = (await call("POST", "/auth/mfa/setup", s.token)).body;
    await call("POST", "/auth/mfa/enable", s.token, { code: totpCode(secret, totpStep(Date.now())) });
    await db.query(`UPDATE public.users SET mfa_secret_enc = $2, mfa_last_step = NULL WHERE email = $1`, [email, encrypt(parseEncryptionKey(encKey), DEV_TOTP_SECRET)]);
  }
  return s.token as string;
}

const platform = await auth!.createOrganization({ kind: "platform", name: "AgroFlux" }, null);
const cerrado = await auth!.createOrganization({ kind: "distributor", name: "Cerrado Insumos Agrícolas", taxId: "12345678000195" }, null);
const safra = await auth!.createOrganization({ kind: "funder", name: "Fundo Safra Crédito Agro", funderType: "fidc" }, null);
const horizonte = await auth!.createOrganization({ kind: "funder", name: "Banco Horizonte", funderType: "bank" }, null);

const dist = await member(cerrado.id, "ana@cerrado.test", "Ana Ribeiro");
const fund = await member(safra.id, "bruno@safra.test", "Bruno Costa");
const bank = await member(horizonte.id, "carla@horizonte.test", "Carla Mendes");
await member(platform.id, "ops@agroflux.test", "Operação AgroFlux");

// ---------- Recebíveis fictícios da distribuidora, em etapas diferentes ----------
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
type Stage = "draft" | "registered" | "confirmed" | "published" | "proposals" | "selected";
const items: { stage: Stage; alias: string; uf: string; cat: string; desc: string; reais: number; issue: number; due: number; offers?: [number, number][] }[] = [
  { stage: "selected", alias: "Produtor MT-014", uf: "MT", cat: "fertilizer", desc: "Fertilizante NPK 20-05-20 · 120 t", reais: 486_000, issue: -40, due: 150, offers: [[420, 35_000], [510, 25_000]] },
  { stage: "proposals", alias: "Produtor GO-207", uf: "GO", cat: "crop_protection", desc: "Defensivos para soja · fungicida e inseticida", reais: 212_500, issue: -25, due: 120, offers: [[480, 30_000], [455, 40_000]] },
  { stage: "proposals", alias: "Produtor MS-031", uf: "MS", cat: "seed", desc: "Sementes de milho safrinha · 800 sacas", reais: 154_800, issue: -18, due: 180, offers: [[0, 0], [560, 20_000]] },
  { stage: "published", alias: "Produtor PR-118", uf: "PR", cat: "fertilizer", desc: "Cloreto de potássio · 60 t", reais: 98_400, issue: -12, due: 210 },
  { stage: "published", alias: "Produtor BA-052", uf: "BA", cat: "crop_protection", desc: "Herbicida pré-emergente para algodão", reais: 327_000, issue: -8, due: 240 },
  { stage: "confirmed", alias: "Produtor MT-221", uf: "MT", cat: "seed", desc: "Sementes de soja · 1.200 sacas", reais: 268_900, issue: -6, due: 160 },
  { stage: "registered", alias: "Produtor TO-009", uf: "TO", cat: "fertilizer", desc: "Ureia agrícola · 45 t", reais: 73_500, issue: -4, due: 130 },
  { stage: "draft", alias: "Produtor GO-340", uf: "GO", cat: "other", desc: "Inoculantes e adjuvantes", reais: 41_200, issue: -1, due: 95 },
];
const terms = (await call("GET", "/terms")).body.version as string;
const order: Stage[] = ["draft", "registered", "confirmed", "published", "proposals", "selected"];
const reached = (s: Stage, goal: Stage) => order.indexOf(s) >= order.indexOf(goal);

// v1.5: as duas primeiras são parcelas 1 e 2 da mesma nota (mesma chave); as demais, uma nota cada.
const sharedKey = testAccessKey();
for (const [i, it] of items.entries()) {
  const data = {
    invoice: i < 2 ? { accessKey: sharedKey, installment: i + 1 } : { accessKey: testAccessKey(), installment: 1 },
    debtor: { alias: it.alias, state: it.uf },
    product: { category: it.cat, description: it.desc },
    cropSeason: "2026/27",
    amountCents: it.reais * 100,
    issueDate: day(it.issue),
    dueDate: day(it.due),
    documentKind: "test_invoice",
  };
  const res = await app.inject({ method: "POST", url: "/api/v1/receivables", headers: { authorization: `Bearer ${dist}` }, payload: form(data, uniquePdf()) });
  if (res.statusCode !== 201) throw new Error(`cadastro: ${res.body}`);
  const id = res.json().id as string;
  if (!reached(it.stage, "registered")) continue;
  await call("POST", `/receivables/${id}/register`, dist);
  await Promise.all([...built.registrar.inflight.values()]);
  if (!reached(it.stage, "confirmed")) continue;
  const link = (await call("POST", `/receivables/${id}/debtor-confirmation`, dist)).body;
  await call("POST", `/confirmations/${link.token}/confirm`);
  await built.confirmations.settle();
  if (!reached(it.stage, "published")) continue;
  await call("POST", `/receivables/${id}/publish`, dist, { acceptTerms: true, termsVersion: terms });
  await built.listings.settle();
  if (!it.offers) continue;
  // [spread do Fundo Safra, tarifa], [spread do Banco Horizonte, tarifa]; spread 0 = sem proposta.
  const offerIds: string[] = [];
  for (const [i, [spreadBps, feesCents]] of it.offers.entries()) {
    if (!spreadBps) continue;
    const [token, org] = i === 0 ? [fund, safra] : [bank, horizonte];
    offerIds.push((await call("POST", `/receivables/${id}/offers`, token, { funderId: org.id, spreadBps, feesCents })).body.offer.id);
  }
  if (it.stage === "selected") await call("POST", `/receivables/${id}/offers/${offerIds[0]}/select`, dist);
}

await app.listen({ port: PORT, host: "127.0.0.1" });
console.log(`
Modo produto local (dados em memória, registro on-chain simulado). API: http://localhost:${PORT}/api/v1
Entre em ${FRONT}/entrar — contas e senha de teste em backend/scripts/dev-accounts.ts.
Código do 2FA (financiador e AgroFlux): npm run dev:totp
`);
