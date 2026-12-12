import { afterEach, beforeAll, expect } from "vitest";
import { dropSchema, openedStores, pgMode, reloadFromDb, sharedDb } from "./pg-mode.js";

if (pgMode) {
  // Inicializar o Postgres (PGlite) leva alguns segundos: fora do tempo do primeiro teste.
  beforeAll(async () => {
    await sharedDb();
  }, 120_000);

  afterEach(async () => {
    const stores = openedStores.splice(0);
    for (const { store, schema } of stores) {
      try {
        await store.flush();
      } catch {
        // Testes que derrubam o banco de propósito.
        continue;
      }
      const reloaded = await reloadFromDb(schema);
      expect(reloaded.snapshot(), `estado gravado no Postgres (${schema}) difere do estado em memória`).toEqual(store.snapshot());
      await dropSchema(schema);
    }
  });
}
