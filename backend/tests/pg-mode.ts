// Modo Postgres da suíte (pendência 10): `TEST_DB=pglite` (Postgres em WebAssembly, sem servidor) ou
// `TEST_DATABASE_URL=postgres://...` (CI). Cada app de teste ganha um schema próprio. Depois de cada teste, o estado
// é recarregado do banco e comparado com o estado em memória: o que não foi gravado aparece como diferença.
import { randomBytes } from "node:crypto";
import { createPgDb, wrapPglite, type Db } from "../src/db/db.js";
import { Store } from "../src/store.js";

export const pgMode: "pglite" | "url" | null = process.env.TEST_DATABASE_URL ? "url" : process.env.TEST_DB === "pglite" ? "pglite" : null;

let shared: Db | null = null;
export async function sharedDb(): Promise<Db> {
  if (shared) return shared;
  if (pgMode === "url") shared = createPgDb(process.env.TEST_DATABASE_URL!);
  else {
    const { PGlite } = await import("@electric-sql/pglite");
    shared = wrapPglite(await PGlite.create());
  }
  return shared;
}

export const openedStores: { store: Store; schema: string }[] = [];

// Um schema por diretório de dados: reabrir o mesmo `dataDir` simula o reinício do servidor sobre o mesmo banco.
const schemaByDir = new Map<string, string>();

export async function openTestPgStore(dataDir: string): Promise<Store> {
  const db = await sharedDb();
  const schema = schemaByDir.get(dataDir) ?? `t_${randomBytes(6).toString("hex")}`;
  schemaByDir.set(dataDir, schema);
  // O fechamento do app não pode encerrar a conexão compartilhada.
  const view: Db = { ...db, close: async () => {} };
  const store = await Store.openPostgres(view, { schema });
  // Só o último store aberto sobre o schema é comparado com o banco.
  const i = openedStores.findIndex((o) => o.schema === schema);
  if (i >= 0) openedStores.splice(i, 1);
  openedStores.push({ store, schema });
  return store;
}

export async function reloadFromDb(schema: string): Promise<Store> {
  const db = await sharedDb();
  return Store.openPostgres({ ...db, close: async () => {} }, { schema });
}

export async function dropSchema(schema: string) {
  const db = await sharedDb();
  await db.exec(`DROP SCHEMA "${schema}" CASCADE`);
}
