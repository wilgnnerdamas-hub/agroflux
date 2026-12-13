// Filtros e ordenação da lista do investidor (F30). Tudo no navegador, sobre o que o marketplace já devolve.
import { daysBetween, todayISO } from "./format";
import type { MarketplaceItem, ProductCategory, Rating } from "./types";

export const RISK_BANDS = { low: ["AA", "A"], mid: ["B", "C"], high: ["D", "E", "F", "G", "H"] } as const satisfies Record<string, readonly Rating[]>;
export type RiskBand = keyof typeof RISK_BANDS;
export type TermBand = "short" | "mid" | "long"; // até 90 · 91–180 · mais de 180 dias até o vencimento
export type AmountBand = "small" | "mid" | "large"; // até R$ 100 mil · R$ 100–500 mil · acima de R$ 500 mil
export type ProposalFilter = "open" | "mine" | "competition";
export type SortKey = "due" | "amount" | "rating" | "recent";

export interface MarketFilters {
  risk: RiskBand[];
  term: TermBand[];
  amount: AmountBand[];
  proposal: ProposalFilter | null;
  uf: string[];
  product: ProductCategory[];
  distributor: string[];
  sort: SortKey;
}

export const EMPTY_FILTERS: MarketFilters = { risk: [], term: [], amount: [], proposal: null, uf: [], product: [], distributor: [], sort: "due" };

const RATING_ORDER: Rating[] = ["AA", "A", "B", "C", "D", "E", "F", "G", "H"];
const list = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);
const pick = <T extends string>(v: string | null, allowed: readonly T[]) => list(v).filter((x): x is T => (allowed as readonly string[]).includes(x));

export function filtersFromParams(p: URLSearchParams): MarketFilters {
  const proposal = p.get("proposta");
  const sort = p.get("ordem");
  return {
    risk: pick(p.get("risco"), ["low", "mid", "high"] as const),
    term: pick(p.get("prazo"), ["short", "mid", "long"] as const),
    amount: pick(p.get("valor"), ["small", "mid", "large"] as const),
    proposal: proposal === "open" || proposal === "mine" || proposal === "competition" ? proposal : null,
    uf: list(p.get("uf")).filter((u) => /^[A-Z]{2}$/.test(u)),
    product: pick(p.get("insumo"), ["fertilizer", "crop_protection", "seed", "other"] as const),
    distributor: list(p.get("distribuidora")),
    sort: sort === "amount" || sort === "rating" || sort === "recent" ? sort : "due",
  };
}

export function filtersToQuery(f: MarketFilters): string {
  const q = new URLSearchParams();
  const put = (k: string, v: string[]) => v.length && q.set(k, v.join(","));
  put("risco", f.risk);
  put("prazo", f.term);
  put("valor", f.amount);
  if (f.proposal) q.set("proposta", f.proposal);
  put("uf", f.uf);
  put("insumo", f.product);
  put("distribuidora", f.distributor);
  if (f.sort !== "due") q.set("ordem", f.sort);
  return q.toString();
}

export const activeCount = (f: MarketFilters) =>
  f.risk.length + f.term.length + f.amount.length + (f.proposal ? 1 : 0) + f.uf.length + f.product.length + f.distributor.length;

export const daysToDue = (it: MarketplaceItem, today = todayISO()) => daysBetween(today, it.receivable.dueDate);

const termBand = (d: number): TermBand => (d <= 90 ? "short" : d <= 180 ? "mid" : "long");
const amountBand = (cents: number): AmountBand => (cents <= 10_000_000 ? "small" : cents <= 50_000_000 ? "mid" : "large");
const riskBand = (r: Rating): RiskBand => ((RISK_BANDS.low as readonly Rating[]).includes(r) ? "low" : (RISK_BANDS.mid as readonly Rating[]).includes(r) ? "mid" : "high");

export function applyFilters(items: MarketplaceItem[], f: MarketFilters, today = todayISO()): MarketplaceItem[] {
  const out = items.filter((it) => {
    const r = it.receivable;
    if (f.risk.length && (!r.risk || !f.risk.includes(riskBand(r.risk.rating)))) return false;
    if (f.term.length && !f.term.includes(termBand(daysToDue(it, today)))) return false;
    if (f.amount.length && !f.amount.includes(amountBand(r.amountCents))) return false;
    if (f.proposal === "open" && it.myOffer) return false;
    if (f.proposal === "mine" && !it.myOffer) return false;
    if (f.proposal === "competition" && it.offerCount - (it.myOffer ? 1 : 0) < 1) return false;
    if (f.uf.length && !f.uf.includes(r.debtor.state)) return false;
    if (f.product.length && !f.product.includes(r.product.category)) return false;
    if (f.distributor.length && !f.distributor.includes(r.distributor.id)) return false;
    return true;
  });
  const rank = (it: MarketplaceItem) => (it.receivable.risk ? RATING_ORDER.indexOf(it.receivable.risk.rating) : 99);
  const cmp: Record<SortKey, (a: MarketplaceItem, b: MarketplaceItem) => number> = {
    due: (a, b) => a.receivable.dueDate.localeCompare(b.receivable.dueDate),
    amount: (a, b) => b.receivable.amountCents - a.receivable.amountCents,
    rating: (a, b) => rank(a) - rank(b),
    recent: (a, b) => b.receivable.createdAt.localeCompare(a.receivable.createdAt),
  };
  return out.sort(cmp[f.sort]);
}
