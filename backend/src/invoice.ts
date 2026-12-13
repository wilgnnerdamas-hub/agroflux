// v1.5 (§17): identificador da nota — chave de acesso da NF-e + parcela. Unicidade, memo v2 e semente da trava on-chain.
import { createHash } from "node:crypto";
import type { Invoice, Receivable } from "./types.js";

/** Só os dígitos da chave (aceita espaços, pontos e traços na digitação). */
export const normalizeAccessKey = (raw: string) => raw.replace(/[\s.\-]/g, "");

/** Dígito verificador da chave de acesso (módulo 11, pesos 2 a 9 da direita para a esquerda). */
export function accessKeyCheckDigit(first43: string): number {
  let sum = 0;
  let w = 2;
  for (let i = first43.length - 1; i >= 0; i--) {
    sum += Number(first43[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
}

/** Mensagem de erro, ou null se a chave for válida (44 dígitos, modelo 55, DV). */
export function accessKeyError(key: string): string | null {
  if (!/^\d{44}$/.test(key)) return "A chave de acesso tem 44 dígitos.";
  if (key.slice(20, 22) !== "55") return "A chave não é de uma NF-e (modelo 55).";
  if (accessKeyCheckDigit(key.slice(0, 43)) !== Number(key[43])) return "Chave de acesso inválida: confira os dígitos.";
  return null;
}

/** Parcela de 1 a 999, com 3 dígitos ("001"). null se inválida. */
export function normalizeInstallment(raw: unknown): string | null {
  const s = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^\d{1,3}$/.test(s) || Number(s) < 1) return null;
  return s.padStart(3, "0");
}

export const identifierHash = (accessKey: string, installment: string) =>
  createHash("sha256").update(`${accessKey}:${installment}`).digest("hex");

export function makeInvoice(accessKey: string, installment: string): Invoice {
  return { accessKey, installment, identifierHash: identifierHash(accessKey, installment) };
}

/** Semente da trava on-chain (§17.5): o identificador da nota, ou o hash do documento em recebíveis sem nota. */
export const lockHash = (r: Receivable) => r.invoice?.identifierHash ?? r.documents[0].sha256;
