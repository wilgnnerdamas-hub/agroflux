// Pendências 5 e 15 (08/12): ambientes, cabeçalhos de segurança e limite de requisições.
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { makeApp } from "./helpers.js";

const prod = { APP_ENV: "production", FRONTEND_ORIGIN: "https://app.exemplo.com", DATABASE_URL: "postgres://u:p@localhost:5432/agroflux", AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") };

describe("APP_ENV", () => {
  it("usa demo por padrão e recusa valor desconhecido", () => {
    expect(loadConfig({}).appEnv).toBe("demo");
    expect(() => loadConfig({ APP_ENV: "prod" })).toThrow(/APP_ENV inválido/);
  });

  it("fora da demo, recusa /demo/reset ligado e origem sem https", () => {
    expect(loadConfig(prod).appEnv).toBe("production");
    expect(() => loadConfig({ ...prod, DEMO_RESET_ENABLED: "true" })).toThrow(/DEMO_RESET_ENABLED/);
    expect(() => loadConfig({ ...prod, FRONTEND_ORIGIN: "http://localhost:3000" })).toThrow(/https/);
    expect(() => loadConfig({ ...prod, APP_ENV: "staging", RATE_LIMIT_PER_MIN: "0" })).toThrow(/RATE_LIMIT/);
    expect(() => loadConfig({ ...prod, DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...prod, AUTH_ENCRYPTION_KEY: "curta" })).toThrow(/AUTH_ENCRYPTION_KEY/);
    expect(() => loadConfig({ ...prod, ASSIGNMENT_ENABLED: "true" })).toThrow(/ASSIGNMENT_ENABLED/);
  });

  it("na demo, /demo/reset continua possível", () => {
    expect(loadConfig({ DEMO_RESET_ENABLED: "true" }).demoResetEnabled).toBe(true);
  });
});

describe("endurecimento da API", () => {
  it("envia cabeçalhos de segurança", async () => {
    const { app } = await makeApp();
    const res = await app.inject({ method: "GET", url: "/api/v1/health" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["strict-transport-security"]).toBeDefined();
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("limita requisições por IP com o envelope de erro do contrato", async () => {
    const { app } = await makeApp(undefined, { env: { RATE_LIMIT_PER_MIN: "3" } });
    for (let i = 0; i < 3; i++) expect((await app.inject({ method: "GET", url: "/api/v1/terms" })).statusCode).toBe(200);
    const res = await app.inject({ method: "GET", url: "/api/v1/terms" });
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("RATE_LIMITED");
    expect(res.json().error.details.retryAfterSeconds).toBeGreaterThan(0);
  });
});
