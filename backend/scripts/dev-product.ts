// Backend em modo produto (APP_ENV=staging, contrato §16) só para desenvolvimento local, sem Docker:
// Postgres em memória (PGlite), registro on-chain simulado e as empresas de teste abaixo. Tudo some ao encerrar.
// Uso: npm run dev:product  →  API em http://localhost:4000/api/v1, convites para http://localhost:3000.
// O frontend precisa de NEXT_PUBLIC_APP_ENV=staging. Nunca use em servidor: não há persistência nem cadeia real.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { wrapPglite } from "../src/db/db.js";
import { fakeChain } from "../tests/helpers.js";

const FRONT = process.env.DEV_FRONTEND_ORIGIN ?? "http://localhost:3000";
const PORT = Number(process.env.PORT ?? 4000);

const db = wrapPglite(await PGlite.create());
const config = loadConfig({
  APP_ENV: "staging",
  FRONTEND_ORIGIN: "https://placeholder.invalid", // a validação de produto exige https; trocado abaixo para o localhost
  DATABASE_URL: "postgres://pglite-em-memoria",
  AUTH_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  CLIMATE_SOURCE: "off",
  CDI_SOURCE: "manual",
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "agroflux-devprod-")),
});
(config as { frontendOrigins: string[] }).frontendOrigins = [FRONT];

const { app, auth } = await buildApp({ config, chain: fakeChain(), db });
await app.listen({ port: PORT, host: "127.0.0.1" });

// Empresas de teste e um convite de administrador para cada uma.
const seed: { kind: "platform" | "distributor" | "funder"; name: string; email: string; funderType?: string }[] = [
  { kind: "platform", name: "AgroFlux", email: "admin@agroflux.test" },
  { kind: "distributor", name: "Distribuidora Teste", email: "ana@distribuidora.test" },
  { kind: "funder", name: "Fundo Teste", email: "bruno@fundo.test", funderType: "fidc" },
];
console.log(`\nModo produto local (dados em memória). API: http://localhost:${PORT}/api/v1\nConvites (uso único, 7 dias):`);
for (const s of seed) {
  const org = await auth!.createOrganization({ kind: s.kind, name: s.name, funderType: s.funderType }, null);
  const inv = await auth!.createInvitation(org.id, { email: s.email, role: "admin" }, null, { ip: "dev" });
  console.log(`  ${s.name.padEnd(20)} ${s.email.padEnd(24)} ${inv.invitationUrl}`);
}
