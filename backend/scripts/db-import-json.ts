// Copia o estado em arquivo (DATA_DIR/db.json + uploads) para o Postgres de DATABASE_URL (B27).
// Recusa se o banco de destino já tiver recebíveis, a não ser com --force (que apaga o destino antes).
// Uso: DATA_DIR=./data DATABASE_URL=postgres://... npm run db:import-json [-- --force]
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createPgDb } from "../src/db/db.js";
import { EXT } from "../src/receivables.js";
import { Store } from "../src/store.js";

const dataDir = path.resolve(process.env.DATA_DIR || "./data");
const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error("Defina DATABASE_URL.");
if (!fs.existsSync(path.join(dataDir, "db.json"))) throw new Error(`Não há db.json em ${dataDir}.`);

const source = new Store(dataDir);
const state = source.snapshot();
const uploads: { id: string; ext: string; bytes: Buffer }[] = [];
for (const r of Object.values(state.receivables)) {
  for (const d of r.documents) {
    const ext = EXT[d.mimeType] ?? "";
    const bytes = await source.readUpload(d.id, ext);
    if (bytes) uploads.push({ id: d.id, ext, bytes });
    else console.warn(`Documento ${d.id} (${r.reference}) não encontrado em uploads.`);
  }
}

const target = await Store.openPostgres(createPgDb(url));
if (target.all().length > 0 && !process.argv.includes("--force")) {
  await target.close();
  throw new Error(`O banco de destino já tem ${target.all().length} recebíveis. Use --force para substituir.`);
}
target.importState(state, uploads);
await target.flush();
await target.close();
console.log(`Importados: ${Object.keys(state.receivables).length} recebíveis, ${uploads.length} documentos.`);
