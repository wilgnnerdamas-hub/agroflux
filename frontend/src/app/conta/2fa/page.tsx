"use client";

// Ativação do 2FA (contrato §16.1–16.2). Obrigatória para financiadores e para a AgroFlux; opcional para distribuidoras.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import { ArrowRight, Check, Copy, ShieldCheck } from "lucide-react";
import { api, toApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { homeFor, useSession } from "@/lib/session";
import { AuthButton, AuthCard, AuthError, AuthLayout, AuthTitle, FirstAccessSteps, authInput } from "@/components/auth/AuthKit";
import { useRequireSession } from "@/components/auth/RequireSession";
import { cx } from "@/components/ui";

function StepItem({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-4">
      <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-ink text-[13px] font-semibold text-white">{n}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-3 pt-[3px]">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {children}
      </div>
    </li>
  );
}

/** Ilustração: um celular com o app autenticador mostrando um código (não é o código real). */
function PhoneHint() {
  const { t } = useI18n();
  return (
    <div role="img" aria-label={t.auth.mfaPhoneAlt} className="hidden h-[140px] w-32 flex-none flex-col gap-2 overflow-hidden rounded-t-[22px] border-[5px] border-b-0 border-ink bg-bg px-2.5 pt-3.5 sm:flex">
      <span className="h-1 w-9 self-center rounded-full bg-border-strong" />
      <span className="text-[10px] text-muted">{t.auth.mfaPhoneApp}</span>
      <div className="flex flex-col gap-1 rounded-[10px] border border-divider bg-surface p-2">
        <span className="text-[10px] font-semibold">AgroFlux</span>
        <span className="font-mono text-[17px] font-medium tracking-[0.04em] text-brand">••• •••</span>
      </div>
    </div>
  );
}

export default function MfaSetupPage() {
  const { t, errorMessage } = useI18n();
  const a = t.auth;
  const router = useRouter();
  const { me, update } = useSession();
  const ready = useRequireSession();
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const asked = useRef(false);

  const alreadyOn = !!me?.user.mfaEnabled && !done;

  useEffect(() => {
    if (!ready || !me || me.user.mfaEnabled || asked.current) return;
    asked.current = true; // um segredo por visita (o modo estrito do React chamaria duas vezes)
    api
      .setupMfa()
      .then(setSetup)
      .catch((e) => setError(toApiError(e)));
  }, [ready, me]);

  useEffect(() => {
    if (!setup) return;
    let alive = true;
    QRCode.toString(setup.otpauthUrl, { type: "svg", margin: 0, errorCorrectionLevel: "M" })
      .then((s) => alive && setQr(s))
      .catch(() => alive && setQr(null));
    return () => {
      alive = false;
    };
  }, [setup]);

  async function enable(e: FormEvent) {
    e.preventDefault();
    if (code.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const m = await api.enableMfa(code);
      setDone(true);
      update(m);
    } catch (err) {
      setError(toApiError(err));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  if (!ready || !me) return <AuthLayout><AuthCard><p className="text-sm text-muted">{a.loading}</p></AuthCard></AuthLayout>;

  const firstAccess = me.organization.kind !== "distributor";
  const home = homeFor({ ...me, mfaSetupRequired: false });

  if (done || alreadyOn) {
    return (
      <AuthLayout width="wide">
        {firstAccess && done && <FirstAccessSteps active={3} />}
        <AuthCard className="items-center px-6 py-12 text-center sm:px-9">
          <span className="agf-pop flex h-16 w-16 items-center justify-center rounded-full bg-brand text-white shadow-[0_0_0_10px_var(--color-brand-soft)]">
            <Check className="h-[30px] w-[30px]" strokeWidth={2.5} aria-hidden />
          </span>
          <AuthTitle eyebrow={a.mfaDoneEyebrow} title={a.mfaDoneTitle} lead={alreadyOn ? a.mfaAlready : a.mfaDoneText} />
          <Link href={home} className="inline-flex min-h-[46px] items-center justify-center gap-2 self-stretch rounded-[10px] bg-brand px-5 text-sm font-medium text-white hover:bg-ink" data-testid="mfa-continue">
            {a.goHome} <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </AuthCard>
      </AuthLayout>
    );
  }

  const grouped = setup?.secret.replace(/(.{4})/g, "$1 ").trim() ?? "";
  return (
    <AuthLayout width="wide">
      {firstAccess && <FirstAccessSteps active={1} />}
      <AuthCard>
        <div className="flex flex-col gap-2.5">
          {firstAccess && (
            <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-amber-line bg-amber-soft px-2.5 py-0.5 text-xs font-medium text-amber-ink">
              <ShieldCheck className="h-3 w-3" strokeWidth={2.5} aria-hidden />
              {a.mfaRequiredBadge}
            </span>
          )}
          <AuthTitle eyebrow={a.mfaEyebrow} title={a.mfaTitle} lead={a.mfaLead(me.organization.name)} />
        </div>
        <ol className="flex flex-col gap-6">
          <StepItem n={1} title={a.mfaStep1}>
            <p className="text-[13px] leading-relaxed text-muted">{a.mfaStep1Text}</p>
          </StepItem>
          <StepItem n={2} title={a.mfaStep2}>
            <div className="flex flex-wrap items-end gap-4">
              <div
                role="img"
                aria-label={a.mfaQrAlt}
                className="h-[148px] w-[148px] flex-none rounded-[14px] border border-border bg-white p-2.5 [&>svg]:h-full [&>svg]:w-full"
                data-testid="mfa-qr"
                dangerouslySetInnerHTML={qr ? { __html: qr } : undefined}
              />
              <ArrowRight className="hidden h-5 w-5 self-center text-[#9dc0ac] sm:block" aria-hidden />
              <PhoneHint />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted">{a.mfaManual}</span>
              <div className="flex items-center gap-2 rounded-[10px] border border-border bg-subtle py-1.5 pl-3 pr-1.5">
                <code className="min-w-0 flex-1 break-all font-mono text-[13px] tracking-[0.06em]" data-testid="mfa-secret">
                  {grouped}
                </code>
                <button
                  type="button"
                  disabled={!setup}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(setup!.secret);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    } catch {
                      /* sem permissão de área de transferência */
                    }
                  }}
                  aria-label={copied ? a.copied : a.copyKey}
                  className="inline-flex min-h-9 min-w-11 flex-none items-center justify-center rounded-lg border border-border bg-surface hover:border-ink"
                >
                  {copied ? <Check className="h-4 w-4 text-brand" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                </button>
              </div>
            </div>
          </StepItem>
          <StepItem n={3} title={a.mfaStep3}>
            <form className="flex flex-wrap items-end gap-2.5" onSubmit={enable}>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="mfa-code" className="text-[13px] font-medium">
                  {a.mfaCodeLabel}
                </label>
                <input
                  id="mfa-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  aria-invalid={error ? true : undefined}
                  className={cx(authInput, "w-[168px] font-mono text-lg tracking-[0.3em]")}
                />
              </div>
              <AuthButton type="submit" loading={busy} disabled={code.length !== 6 || !setup} data-testid="mfa-enable">
                {a.mfaActivate}
              </AuthButton>
            </form>
            {error && <AuthError>{errorMessage(error)}</AuthError>}
          </StepItem>
        </ol>
      </AuthCard>
      <SignedInFooter />
    </AuthLayout>
  );

  function SignedInFooter() {
    return (
      <div className="flex flex-wrap justify-between gap-3 px-1 text-[13px] text-muted">
        <span>
          {a.signedInAs} <strong className="font-medium text-ink">{me!.user.email}</strong>
        </span>
        <SignOutLink onDone={() => router.replace("/entrar")} />
      </div>
    );
  }
}

function SignOutLink({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const { signOut } = useSession();
  return (
    <button
      type="button"
      className="text-brand hover:text-ink"
      onClick={async () => {
        await signOut();
        onDone();
      }}
    >
      {t.auth.signOut}
    </button>
  );
}
