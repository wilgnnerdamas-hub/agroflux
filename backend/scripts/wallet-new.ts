// Gera a carteira pagadora da Devnet e grava a secret em backend/.env (fora do git).
// Mostra só a chave pública. Uso: npm run wallet:new [-- --force]
// Com `-- --print`: não grava nada e mostra a secret no terminal, para colar no painel do provedor (outro ambiente).
import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

const root = path.resolve(import.meta.dirname, "..");
const envPath = path.join(root, ".env");
const examplePath = path.join(root, ".env.example");
const force = process.argv.includes("--force");

if (process.argv.includes("--print")) {
  const kp = Keypair.generate();
  console.log("Carteira nova da Devnet (nada foi gravado). Copie a secret para o painel e feche o terminal.");
  console.log(`Chave pública: ${kp.publicKey.toBase58()}`);
  console.log(`SOLANA_FEE_PAYER_SECRET=${bs58.encode(kp.secretKey)}`);
  process.exit(0);
}

let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : fs.readFileSync(examplePath, "utf8");
const current = env.match(/^SOLANA_FEE_PAYER_SECRET=(.*)$/m)?.[1]?.trim();
if (current && !force) {
  console.error("Já existe SOLANA_FEE_PAYER_SECRET em backend/.env. Use --force para substituir.");
  process.exit(1);
}

const kp = Keypair.generate();
const line = `SOLANA_FEE_PAYER_SECRET=${bs58.encode(kp.secretKey)}`;
env = /^SOLANA_FEE_PAYER_SECRET=.*$/m.test(env)
  ? env.replace(/^SOLANA_FEE_PAYER_SECRET=.*$/m, line)
  : `${env.trimEnd()}\n${line}\n`;
fs.writeFileSync(envPath, env, { mode: 0o600 });

console.log("Carteira da Devnet criada e gravada em backend/.env.");
console.log(`Chave pública: ${kp.publicKey.toBase58()}`);
console.log("Próximo passo: npm run wallet:airdrop");
