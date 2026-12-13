"use client";

// Entrada do produto (contrato §16.2): e-mail e senha; se a conta tem 2FA, o código do app autenticador.
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ChevronLeft } from "lucide-react";
import { api, toApiError } from "@/lib/api";
import { PRODUCT } from "@/lib/env";
import { useI18n } from "@/lib/i18n";
import { homeFor, safeNext, useSession } from "@/lib/session";
import type { Me } from "@/lib/types";
import { AuthButton, AuthCard, AuthError, AuthField, AuthLayout, AuthTitle } from "@/components/auth/AuthKit";
import { CodeInput } from "@/components/auth/CodeInput";

export default function SignInPage() {
  const { t, errorMessage } = useI18n();
  const a = t.auth;
  const router = useRouter();
  const { status, me, expired, signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [next, setNext] = useState<string | null>(null);

  useEffect(() => {
    setNext(safeNext(new URLSearchParams(window.location.search).get("next")));
  }, []);

  // Na demo não há login; já autenticado, segue para a tela da empresa.
  useEffect(() => {
    if (!PRODUCT) router.replace("/");
    else if (status === "ready" && me) router.replace(go(me));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, me]);

  const go = (m: Me) => (m.mfaSetupRequired ? "/conta/2fa" : (next ?? homeFor(m)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.login(email.trim(), password);
      if ("mfaRequired" in r) {
        setChallenge(r.challenge);
        setCode("");
      } else {
        signIn(r);
      }
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(c: string) {
    if (!challenge || c.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      signIn(await api.verifyMfa(challenge, c));
    } catch (err) {
      setError(toApiError(err));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  if (challenge) {
    return (
      <AuthLayout>
        <AuthCard>
          <button
            type="button"
            onClick={() => {
              setChallenge(null);
              setError(null);
              setPassword("");
            }}
            className="inline-flex min-h-6 items-center gap-1.5 self-start text-[13px] text-muted hover:text-ink"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
            {a.otherAccount}
          </button>
          <AuthTitle eyebrow={a.codeStep} title={a.codeTitle} lead={a.codeLead(email.trim())} />
          <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              void verify(code);
            }}
          >
            <div className="flex flex-col gap-2.5">
              <CodeInput value={code} onChange={setCode} onComplete={(c) => void verify(c)} disabled={busy} invalid={!!error} />
              <p className="text-xs text-muted">{a.codeHint}</p>
            </div>
            {error && <AuthError>{errorMessage(error)}</AuthError>}
            <AuthButton type="submit" loading={busy} disabled={code.length !== 6} data-testid="mfa-submit">
              {a.confirm}
            </AuthButton>
          </form>
        </AuthCard>
        <p className="text-center text-[13px] leading-relaxed text-muted">{a.lostApp}</p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthCard>
        <AuthTitle eyebrow={a.secureAccess} title={a.signInTitle} lead={a.signInLead} />
        {expired && !error && <div className="rounded-[10px] border border-amber-line bg-amber-soft px-3 py-2.5 text-[13px] text-amber-ink">{a.expired}</div>}
        {error && (
          <AuthError>
            {errorMessage(error)}
            {error.code === "INVALID_CREDENTIALS" && <> {a.lockedHint}</>}
          </AuthError>
        )}
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <AuthField id="email" label={a.email} type="email" autoComplete="username" required placeholder={a.emailPlaceholder} value={email} onChange={(e) => setEmail(e.target.value)} />
          <AuthField id="password" label={a.password} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <AuthButton type="submit" loading={busy} className="mt-1.5" data-testid="signin-submit">
            {a.signIn}
          </AuthButton>
        </form>
      </AuthCard>
      <p className="text-center text-[13px] leading-relaxed text-muted">{a.inviteOnly}</p>
    </AuthLayout>
  );
}
