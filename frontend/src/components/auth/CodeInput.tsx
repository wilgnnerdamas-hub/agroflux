"use client";

import { useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { cx } from "@/components/ui";

/** Seis caixas para o código TOTP: avança sozinho, aceita colar o código inteiro e chama `onComplete` no sexto dígito. */
export function CodeInput({ value, onChange, onComplete, disabled, invalid }: { value: string; onChange: (v: string) => void; onComplete: (v: string) => void; disabled?: boolean; invalid?: boolean }) {
  const { t } = useI18n();
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");

  const set = (next: string) => {
    const clean = next.replace(/\D/g, "").slice(0, 6);
    onChange(clean);
    refs.current[Math.min(clean.length, 5)]?.focus();
    if (clean.length === 6) onComplete(clean);
  };

  return (
    <div className="grid grid-cols-6 gap-2" role="group" aria-label={t.auth.codeLabel}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          aria-label={t.auth.digit(i + 1)}
          aria-invalid={invalid || undefined}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          autoFocus={i === 0}
          disabled={disabled}
          value={d}
          data-testid={`code-${i}`}
          onChange={(e) => {
            let v = e.target.value.replace(/\D/g, "");
            if (!v) return onChange(value.slice(0, i));
            // Caixa já preenchida: fica o dígito novo. Vários dígitos (preenchimento automático) entram em sequência.
            if (d && v.length === 2) v = v[0] === d ? v[1] : v[0];
            set(value.slice(0, i) + v + value.slice(i + 1));
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !d && i > 0) {
              e.preventDefault();
              onChange(value.slice(0, i - 1));
              refs.current[i - 1]?.focus();
            }
          }}
          onPaste={(e) => {
            e.preventDefault();
            set(e.clipboardData.getData("text"));
          }}
          className={cx(
            "agf-input h-14 min-w-0 rounded-xl border text-center text-2xl font-medium tabular-nums text-ink disabled:opacity-60",
            d ? "agf-pop border-brand-line bg-brand-softer" : "border-border bg-surface",
            invalid && "border-bad",
          )}
        />
      ))}
    </div>
  );
}
