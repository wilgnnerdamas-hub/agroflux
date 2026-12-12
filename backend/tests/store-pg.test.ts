// Pendência 10 (B27): persistência no Postgres. Roda sempre, com PGlite (Postgres em WebAssembly).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { wrapPglite, type Db } from "../src/db/db.js";
import { migrate, MIGRATIONS } from "../src/db/migrations.js";
import { Store } from "../src/store.js";
import { createPublished, createRegistered, form, makeApp, uniquePdf, validInput } from "./helpers.js";

let pglite: PGlite;
let db: Db;
let n = 0;
const schema = () => `pg_${process.pid}_${++n}`;
const open = (s: string, onFatal?: (e: unknown) => void) => Store.openPostgres(db, { schema: s, onFatal });

beforeAll(async () => {
  pglite = await PGlite.create();
  db = { ...wrapPglite(pglite), close: async () => {} };
}, 120_000);
afterAll(async () => {
  await pglite?.close();
});

describe("Postgres", () => {
  it("aplica as migrações uma vez só", async () => {
    const s = schema();
    expect(await migrate(db, s)).toEqual(MIGRATIONS.map((m) => m.version));
    expect(await migrate(db, s)).toEqual([]);
  });

  it("recusa nome de schema inseguro", async () => {
    await expect(migrate(db, 'x"; DROP TABLE y; --')).rejects.toThrow(/Schema inválido/);
  });

  it("o estado sobrevive ao reinício: fluxo até a publicação, propostas, tokens e contadores", async () => {
    const s = schema();
    const built = await makeApp(undefined, { store: await open(s) });
    const { id } = await createPublished(built);
    await built.store.flush();

    const reloaded = await open(s);
    expect(reloaded.snapshot()).toEqual(built.store.snapshot());
    expect(reloaded.get(id)?.status).toBe("published");
    expect(reloaded.getOffers(id)?.length).toBeGreaterThan(0);
    expect(reloaded.nextReference()).toBe("AGF-0002");
  });

  it("guarda o documento no banco e detecta adulteração", async () => {
    const s = schema();
    const built = await makeApp(undefined, { store: await open(s) });
    const { id } = await createRegistered(built);
    const doc = built.store.get(id)!.documents[0];
    expect(await built.store.readUpload(doc.id, ".pdf")).not.toBeNull();

    await db.query(`UPDATE "${s}".documents SET bytes = $1 WHERE id = $2`, [Buffer.from("%PDF-1.4 adulterado"), doc.id]);
    const v = (await built.app.inject({ method: "GET", url: `/api/v1/receivables/${id}/verification` })).json();
    expect(v.checks.find((c: { name: string }) => c.name === "document_hash_matches").passed).toBe(false);
  });

  it("o token do link de aceite nunca é gravado em claro", async () => {
    const s = schema();
    const built = await makeApp(undefined, { store: await open(s) });
    const { id } = await createRegistered(built);
    const { token } = (await built.app.inject({ method: "POST", url: `/api/v1/receivables/${id}/debtor-confirmation` })).json();
    await built.store.flush();
    const { rows } = await db.query(`SELECT * FROM "${s}".confirmation_tokens`);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("reset apaga os dados e mantém as configurações", async () => {
    const s = schema();
    const store = await open(s);
    const built = await makeApp(undefined, { store });
    await createRegistered(built);
    store.putSettings({ ...store.getSettings(), platformFeeBps: 77 });
    store.reset();
    await store.flush();
    const reloaded = await open(s);
    expect(reloaded.all()).toEqual([]);
    expect(reloaded.getSettings().platformFeeBps).toBe(77);
    const { rows } = await db.query<{ c: number }>(`SELECT count(*)::int AS c FROM "${s}".documents`);
    expect(rows[0].c).toBe(0);
  });

  it("importa um estado em arquivo JSON (db.json + uploads)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agroflux-import-"));
    const json = new Store(dir);
    const built = await makeApp(undefined, { store: json });
    const { id } = await createRegistered(built);
    const doc = json.get(id)!.documents[0];
    const bytes = (await json.readUpload(doc.id, ".pdf"))!;

    const s = schema();
    const pgStore = await open(s);
    pgStore.importState(json.snapshot(), [{ id: doc.id, ext: ".pdf", bytes }]);
    await pgStore.flush();
    const reloaded = await open(s);
    expect(reloaded.snapshot()).toEqual(json.snapshot());
    expect((await reloaded.readUpload(doc.id, ".pdf"))?.equals(bytes)).toBe(true);
  });

  it("falha na gravação: a resposta vira erro, o store trava e avisa (para o processo reiniciar)", async () => {
    const s = schema();
    const onFatal = vi.fn();
    const store = await open(s, onFatal);
    const built = await makeApp(undefined, { store });
    await createRegistered(built);
    await store.flush();
    await db.exec(`DROP TABLE "${s}".receivables`);

    const res = await built.app.inject({ method: "POST", url: "/api/v1/receivables", payload: form(validInput(), uniquePdf()) });
    expect(res.statusCode).toBe(500);
    expect(onFatal).toHaveBeenCalled();
    await expect(store.flush()).rejects.toBeDefined();
  });
});
