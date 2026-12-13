"use client";
// Filtros da lista do investidor (F30): quatro grupos à vista, UF/insumo/distribuidora em "Mais filtros", ordenação,
// contador e "Limpar". O estado mora na URL (dá para compartilhar uma lista filtrada).
import { useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { activeCount, EMPTY_FILTERS, type MarketFilters as Filters, type SortKey } from "@/lib/marketFilters";
import type { MarketplaceItem, ProductCategory } from "@/lib/types";
import { cx } from "@/components/ui";

function Chip({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-testid={testId}
      className={cx(
        "inline-flex h-9 items-center rounded-full border px-3 text-[13px] transition-colors",
        on ? "border-brand bg-brand-soft font-medium text-brand" : "border-border bg-surface text-muted hover:border-border-strong hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs text-faint">{label}</span>
      {children}
    </div>
  );
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function MarketFilters({
  filters: f,
  onChange,
  items,
  shown,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  items: MarketplaceItem[];
  shown: number;
}) {
  const { t } = useI18n();
  const l = t.funder.filters;
  const extra = f.uf.length + f.product.length + f.distributor.length;
  const [more, setMore] = useState(extra > 0);
  // No celular, o painel começa recolhido atrás de um botão "Filtros".
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<Filters>) => onChange({ ...f, ...patch });

  // Opções dos filtros secundários: só o que existe na lista.
  const ufs = [...new Set(items.map((i) => i.receivable.debtor.state))].sort();
  const products = [...new Set(items.map((i) => i.receivable.product.category))] as ProductCategory[];
  const distributors = [...new Map(items.map((i) => [i.receivable.distributor.id, i.receivable.distributor.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const active = activeCount(f);

  return (
    <section aria-label={l.label} className="rounded-[14px] border border-border bg-surface p-4" data-testid="market-filters">
      <div className="flex items-center justify-between gap-3 sm:hidden">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex h-10 items-center gap-2 text-sm font-medium text-ink"
          data-testid="filter-toggle"
        >
          <SlidersHorizontal className="h-4 w-4 text-brand" aria-hidden />
          {l.title}
          {active > 0 && <span className="rounded-full bg-brand px-1.5 text-[11px] text-white">{active}</span>}
        </button>
        {!open && <span className="text-[13px] text-muted">{l.count(shown, items.length)}</span>}
      </div>
      <div className={cx(open ? "mt-3 block" : "hidden", "sm:mt-0 sm:block")}>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <Group label={l.risk}>
          {(["low", "mid", "high"] as const).map((b) => (
            <Chip key={b} on={f.risk.includes(b)} onClick={() => set({ risk: toggle(f.risk, b) })} testId={`filter-risk-${b}`}>{l.riskBands[b]}</Chip>
          ))}
        </Group>
        <Group label={l.term}>
          {(["short", "mid", "long"] as const).map((b) => (
            <Chip key={b} on={f.term.includes(b)} onClick={() => set({ term: toggle(f.term, b) })} testId={`filter-term-${b}`}>{l.termBands[b]}</Chip>
          ))}
        </Group>
        <Group label={l.amount}>
          {(["small", "mid", "large"] as const).map((b) => (
            <Chip key={b} on={f.amount.includes(b)} onClick={() => set({ amount: toggle(f.amount, b) })} testId={`filter-amount-${b}`}>{l.amountBands[b]}</Chip>
          ))}
        </Group>
        <Group label={l.proposal}>
          {(["open", "mine", "competition"] as const).map((p) => (
            <Chip key={p} on={f.proposal === p} onClick={() => set({ proposal: f.proposal === p ? null : p })} testId={`filter-proposal-${p}`}>{l.proposalOptions[p]}</Chip>
          ))}
        </Group>
      </div>

      {more && (
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-3 border-t border-divider pt-3">
          <Group label={l.uf}>
            {ufs.map((u) => <Chip key={u} on={f.uf.includes(u)} onClick={() => set({ uf: toggle(f.uf, u) })} testId={`filter-uf-${u}`}>{u}</Chip>)}
          </Group>
          <Group label={l.product}>
            {products.map((c) => <Chip key={c} on={f.product.includes(c)} onClick={() => set({ product: toggle(f.product, c) })}>{t.status.product[c]}</Chip>)}
          </Group>
          <Group label={l.distributor}>
            {distributors.map(([id, name]) => <Chip key={id} on={f.distributor.includes(id)} onClick={() => set({ distributor: toggle(f.distributor, id) })}>{name}</Chip>)}
          </Group>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-divider pt-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setMore((m) => !m)}
            aria-expanded={more}
            className="inline-flex h-9 items-center gap-1.5 text-[13px] font-medium text-brand hover:underline"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            {more ? l.fewer : l.more}
            {!more && extra > 0 && <span className="rounded-full bg-brand px-1.5 text-[11px] text-white">{extra}</span>}
          </button>
          <span className="text-[13px] text-muted" aria-live="polite" data-testid="filter-count">{l.count(shown, items.length)}</span>
          {active > 0 && (
            <button type="button" onClick={() => onChange({ ...EMPTY_FILTERS, sort: f.sort })} className="inline-flex h-9 items-center gap-1 text-[13px] text-muted hover:text-ink" data-testid="filter-clear">
              <X className="h-3.5 w-3.5" aria-hidden /> {l.clear}
            </button>
          )}
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted">
          {l.sort}
          <select
            value={f.sort}
            onChange={(e) => set({ sort: e.target.value as SortKey })}
            className="agf-input h-9 rounded-[10px] border border-border bg-surface px-2 text-[13px] text-ink"
            data-testid="filter-sort"
          >
            {(["due", "amount", "rating", "recent"] as const).map((k) => <option key={k} value={k}>{l.sortOptions[k]}</option>)}
          </select>
        </label>
      </div>
      </div>
    </section>
  );
}
