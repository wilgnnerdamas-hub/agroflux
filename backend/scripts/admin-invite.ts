// Primeiro acesso da AgroFlux fora da demo (contrato v1.4, §16.2): cria a empresa "AgroFlux" (plataforma), se ainda
// não existir, e um convite de administrador. Imprime o link do convite (válido por 7 dias, uso único).
// Uso, no servidor (Railway: "railway run"): npm run admin:invite -- pessoa@empresa.com
import "dotenv/config";
import { parseEncryptionKey } from "../src/auth/crypto.js";
import { AuthService } from "../src/auth/service.js";
import { loadConfig } from "../src/config.js";
import { createPgDb } from "../src/db/db.js";
import { migrate } from "../src/db/migrations.js";

const email = process.argv[2];
if (!email) throw new Error("Informe o e-mail: npm run admin:invite -- pessoa@empresa.com");
const config = loadConfig();
if (!config.databaseUrl || !config.authEncryptionKey) throw new Error("Defina DATABASE_URL e AUTH_ENCRYPTION_KEY.");

const db = createPgDb(config.databaseUrl);
try {
  await migrate(db);
  const auth = new AuthService(db, "public", parseEncryptionKey(config.authEncryptionKey), Date.now, config.frontendOrigins[0]);
  await auth.init();
  const platform = auth.organizations("platform")[0] ?? (await auth.createOrganization({ kind: "platform", name: "AgroFlux" }, null));
  const inv = await auth.createInvitation(platform.id, { email, role: "admin" }, null, { ip: "cli" });
  console.log(`Convite de administrador da AgroFlux para ${email} (vence em ${inv.expiresAt}):\n${inv.invitationUrl}`);
} finally {
  await db.close();
}
