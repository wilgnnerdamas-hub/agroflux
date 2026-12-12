// `npm run test:pg`: a suíte inteira sobre o Postgres (PGlite), com a comparação banco × memória depois de cada teste.
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.js";

export default mergeConfig(base, defineConfig({ test: { env: { TEST_DB: "pglite" }, maxWorkers: 2 } }));
