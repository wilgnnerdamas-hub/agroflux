// v1.5 (§17): chave de acesso da NF-e + parcela. Espelha o backend (src/invoice.ts) só para retorno imediato.
export const normalizeAccessKey = (raw: string) => raw.replace(/[\s.\-]/g, "");

function checkDigit(first43: string): number {
  let sum = 0;
  let w = 2;
  for (let i = first43.length - 1; i >= 0; i--) {
    sum += Number(first43[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
}

export type AccessKeyProblem = "length" | "model" | "digit";

export function accessKeyProblem(key: string): AccessKeyProblem | null {
  if (!/^\d{44}$/.test(key)) return "length";
  if (key.slice(20, 22) !== "55") return "model";
  if (checkDigit(key.slice(0, 43)) !== Number(key[43])) return "digit";
  return null;
}

export const validInstallment = (raw: string) => /^\d{1,3}$/.test(raw.trim()) && Number(raw) >= 1;

/** Chave em blocos de 4 dígitos, como no DANFE. */
export const formatAccessKey = (key: string) => key.replace(/(\d{4})(?=\d)/g, "$1 ");
