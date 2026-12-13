"use client";

// Peças das telas de acesso do produto (contrato §16): painel da marca, cartão, rótulos e campos.
// Protótipo aprovado em 12/12/2026 ("AgroFlux — telas de acesso", versão 2).
import Link from "next/link";
import type { InputHTMLAttributes, ReactNode } from "react";
import { ArrowRight, Check, Loader2, Lock, ShieldCheck, SquareCheckBig } from "lucide-react";
import { AGROFLUX_COLORS, AgroFluxLogo } from "@/components/AgroFluxLogo";
import { useI18n } from "@/lib/i18n";
import { LanguageToggle } from "@/components/AppShell";
import { cx } from "@/components/ui";

const PANEL_TX = ["5xK…9fQ", "3mP…a7D", "8tR…c2L"];

/** Painel escuro à esquerda: proposta de valor e uma miniatura ilustrativa do passaporte digital. */
function BrandPanel() {
  const { t } = useI18n();
  const a = t.auth;
  const trustIcons = [Lock, ShieldCheck, SquareCheckBig];
  return (
    <aside className="agf-auth-panel flex flex-[1_1_520px] flex-col justify-between gap-8 bg-ink px-6 py-8 text-white sm:px-12 sm:py-10">
      <Link href="/" className="self-start" aria-label="AgroFlux">
        {/* Sobre fundo escuro: folha menta e nome branco (regra de contraste da marca). */}
        <AgroFluxLogo variant="lockup" size={34} color={AGROFLUX_COLORS.mint} textColor="#FFFFFF" aria-hidden />
      </Link>
      <div className="flex max-w-[460px] flex-col gap-7">
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#9dc0ac]">{a.panelEyebrow}</span>
        <p className="text-[22px] font-light leading-[1.25] tracking-[-0.02em] sm:text-[28px]">
          {a.panelLead} <span className="font-medium text-[#9dc0ac]">{a.panelLeadStrong}</span>.
        </p>
        <div className="hidden flex-col gap-4 rounded-2xl border border-[#2f4038] bg-white/[0.04] p-5 shadow-[0_24px_48px_-24px_rgba(0,0,0,0.6)] md:flex" aria-label={a.panelExample}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] uppercase tracking-[0.1em] text-[#9dc0ac]">
                {a.panelPassport} · {a.panelExample}
              </span>
              <span className="text-[15px] font-medium">AGF-0042 · NPK</span>
            </div>
            <span className="text-[17px] font-medium tabular-nums">R$ 150.000,00</span>
          </div>
          <ol className="flex flex-col gap-3.5">
            {a.panelSteps.map((s, i) => (
              <li key={s} className="relative flex items-start gap-3">
                {i < a.panelSteps.length - 1 && <span aria-hidden className="absolute bottom-[-14px] left-[10px] top-6 w-px bg-[#2f4038]" />}
                <span className="relative flex h-[21px] w-[21px] flex-none items-center justify-center rounded-full bg-brand">
                  <Check className="h-[11px] w-[11px]" strokeWidth={3} aria-hidden />
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[13px] text-[#e8efe9]">{s}</span>
                  <span className="font-mono text-[11px] text-[#b9b0f5]">
                    {a.panelOnchain} · {PANEL_TX[i]}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2f4038] pt-3.5 text-xs text-[#a9b6ae]">
            <span>
              {a.panelRisk} <strong className="font-medium text-white">A</strong> · {a.panelAccepted}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#b9b0f5]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#8b7ff0]" aria-hidden />
              {a.panelSolana}
            </span>
          </div>
        </div>
      </div>
      <ul className="hidden flex-wrap gap-5 text-xs text-[#a9b6ae] sm:flex">
        {a.trust.map((label, i) => {
          const Icon = trustIcons[i];
          return (
            <li key={label} className="flex items-center gap-2">
              <Icon className="h-3.5 w-3.5 text-[#9dc0ac]" strokeWidth={2} aria-hidden />
              {label}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

/** Página de acesso: painel da marca + área do formulário (no celular, o painel fica em cima). */
export function AuthLayout({ children, width = "narrow" }: { children: ReactNode; width?: "narrow" | "wide" }) {
  return (
    <div className="flex min-h-screen flex-wrap bg-bg">
      <BrandPanel />
      <main className="agf-dots flex min-w-0 flex-[999_1_560px] flex-col px-4 pb-12 pt-6 sm:px-6">
        <div className="flex justify-end">
          <LanguageToggle />
        </div>
        <div className="flex flex-1 items-center justify-center py-6">
          <div className={cx("agf-rise flex w-full flex-col gap-5", width === "wide" ? "max-w-[600px]" : "max-w-[440px]")}>{children}</div>
        </div>
      </main>
    </div>
  );
}

export function AuthCard({ children, className, flush }: { children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section
      className={cx(
        "flex flex-col rounded-2xl border border-border bg-surface shadow-[0_1px_2px_rgba(22,32,27,0.04),0_12px_32px_-12px_rgba(22,32,27,0.12)]",
        flush ? "overflow-hidden" : "gap-6 p-6 sm:p-9",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function AuthTitle({ eyebrow, title, lead }: { eyebrow: ReactNode; title: ReactNode; lead?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-brand">{eyebrow}</span>
      <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] sm:text-[30px]">{title}</h1>
      {lead && <p className="text-[15px] font-light leading-relaxed text-muted">{lead}</p>}
    </div>
  );
}

export const authInput =
  "agf-input block h-[46px] w-full rounded-[10px] border border-border bg-surface px-3.5 text-sm text-ink placeholder:text-empty aria-[invalid=true]:border-bad";

export function AuthField({
  id,
  label,
  error,
  hint,
  children,
  ...rest
}: { id: string; label: ReactNode; error?: string; hint?: ReactNode; children?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <input id={id} className={authInput} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined} {...rest} />
      {children}
      {hint && !error && <span className="text-xs text-faint">{hint}</span>}
      {error && (
        <span id={`${id}-err`} className="text-xs text-bad">
          {error}
        </span>
      )}
    </div>
  );
}

export function AuthButton({ children, loading, className, ...rest }: { loading?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={cx(
        "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[10px] bg-brand px-5 text-sm font-medium text-white transition-colors duration-200 hover:bg-ink active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      disabled={loading || rest.disabled}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
      {!loading && <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden />}
    </button>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="agf-rise rounded-[10px] border border-[#f3c7c3] bg-bad-soft px-3 py-2.5 text-[13px] leading-snug text-[#8f1d14]">
      {children}
    </div>
  );
}

/** Indicador Criar acesso → Ativar 2FA → Pronto. `active` = 3 marca tudo concluído. */
export function FirstAccessSteps({ active }: { active: number }) {
  const { t } = useI18n();
  const names = t.auth.steps;
  return (
    <ol aria-label={t.auth.stepsLabel} className="flex items-center gap-2.5">
      {names.map((n, i) => {
        const done = i < active;
        const cur = i === active;
        return (
          <li key={n} className="contents">
            <span className={cx("flex items-center gap-2 text-[13px]", cur ? "font-medium text-ink" : done ? "text-brand" : "text-faint")} aria-current={cur ? "step" : undefined}>
              <span
                className={cx(
                  "flex h-[22px] w-[22px] items-center justify-center rounded-full border text-[11px] font-semibold",
                  done || cur ? "border-brand bg-brand text-white" : "border-border-strong bg-surface text-faint",
                )}
              >
                {done ? <Check className="h-[11px] w-[11px]" strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              {n}
            </span>
            {i < names.length - 1 && <span aria-hidden className={cx("h-px min-w-4 flex-1", done ? "bg-brand" : "bg-border")} />}
          </li>
        );
      })}
    </ol>
  );
}

/** Força da senha (0–4), só como orientação; a regra que vale é a do backend (12 a 128 caracteres). */
export function passwordScore(pw: string): number {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 12) s++;
  if (pw.length >= 16) s++;
  if (/[0-9]/.test(pw) && /[a-zA-Z]/.test(pw)) s++;
  if (/[^a-zA-Z0-9]/.test(pw) || pw.length >= 20) s++;
  if (pw.length < 12) s = Math.min(s, 1);
  return Math.max(s, 1);
}

export function StrengthMeter({ password, id }: { password: string; id: string }) {
  const { t } = useI18n();
  const level = passwordScore(password);
  const tones = ["bg-bad", "bg-amber", "bg-green-mid", "bg-brand"];
  const text = ["text-bad", "text-amber-text", "text-brand", "text-brand"];
  return (
    <div id={id} className="flex items-center gap-2.5" aria-live="polite">
      <div aria-hidden className="grid flex-1 grid-cols-4 gap-1">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cx("h-1 rounded-full transition-colors duration-300", level && i < level ? tones[level - 1] : "bg-divider")} />
        ))}
      </div>
      <span className={cx("min-w-[72px] text-right text-xs font-medium", level ? text[level - 1] : "")}>{level ? t.auth.strength[level - 1] : ""}</span>
    </div>
  );
}
