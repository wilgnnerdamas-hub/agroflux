// Ambiente do frontend (decisão G5). "demo": entrada sem login ("entrar como", D18).
// "staging" ou "production": produto com login, empresas reais e sem simulados (contrato §16).
export type AppEnv = "demo" | "staging" | "production";

const raw = process.env.NEXT_PUBLIC_APP_ENV;
export const APP_ENV: AppEnv = raw === "staging" || raw === "production" ? raw : "demo";
export const PRODUCT = APP_ENV !== "demo";
