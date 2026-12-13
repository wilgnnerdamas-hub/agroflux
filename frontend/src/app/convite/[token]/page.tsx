"use client";

// Aceite de convite (contrato §16.2): a pessoa cria nome e senha; financiador e AgroFlux seguem para ativar o 2FA.
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Clock } from "lucide-react";
import { api, toApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { homeFor, useSession } from "@/lib/session";
import type { InvitationSummary } from "@/lib/types";
import { AuthButton, AuthCard, AuthError, AuthField, AuthLayout, AuthTitle, FirstAccessSteps, StrengthMeter } from "@/components/auth/AuthKit";

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export default function InvitationPage() {
  const { t, errorMessage } = useI18n();
  const a = t.auth;
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const { signIn } = useSession();
  const [inv, setInv] = useState<InvitationSummary | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "invalid">("loading");
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .getInvitation(token)
      .then((r) => {
        if (!alive) return;
        setInv(r);
        setState("ok");
      })
      .catch((e) => {
        if (!alive) return;
        const err = toApiError(e);
        if (err.code === "INVITATION_INVALID" || err.code === "NOT_FOUND") setState("invalid");
        else setLoadError(err);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (name.trim().length < 2) fe.name = a.nameRequired;
    if (password.length < 12) fe.password = a.tooShort;
    else if (password !== confirm) fe.confirm = a.mismatch;
    setFieldErr(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    setError(null);
    try {
      const s = await api.acceptInvitation(token, name.trim(), password);
      signIn(s);
      router.replace(homeFor(s));
    } catch (err) {
      const ae = toApiError(err);
      if (ae.code === "INVITATION_INVALID") setState("invalid");
      else {
        setFieldErr(ae.fieldErrors ?? {});
        setError(ae);
      }
    } finally {
      setBusy(false);
    }
  }

  if (state === "invalid") {
    return (
      <AuthLayout>
        <AuthCard className="items-start">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-soft">
            <Clock className="h-[22px] w-[22px] text-amber-ink" aria-hidden />
          </span>
          <AuthTitle eyebrow={a.inviteEyebrow} title={a.inviteInvalidTitle} lead={a.inviteInvalidText} />
          <Link href="/entrar" className="text-sm font-medium text-brand hover:text-ink">
            {a.haveAccess}
          </Link>
        </AuthCard>
      </AuthLayout>
    );
  }

  if (!inv) {
    return (
      <AuthLayout>
        <AuthCard>{loadError ? <AuthError>{errorMessage(loadError)}</AuthError> : <p className="text-sm text-muted">{a.loading}</p>}</AuthCard>
      </AuthLayout>
    );
  }

  const needsMfa = inv.organization.kind !== "distributor";
  return (
    <AuthLayout>
      {needsMfa && <FirstAccessSteps active={0} />}
      <AuthCard flush>
        <div className="flex items-center gap-3.5 border-b border-brand-line bg-brand-softer px-6 py-5 sm:px-9">
          <span className="flex h-[46px] w-[46px] flex-none items-center justify-center rounded-xl bg-ink text-[15px] font-semibold tracking-[0.04em] text-[#9dc0ac]" aria-hidden>
            {initials(inv.organization.name)}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[13px] text-muted">
              {a.inviteFor} · {a.kindName[inv.organization.kind]}
            </span>
            <span className="truncate text-[17px] font-semibold">{inv.organization.name}</span>
          </div>
          <span className="flex-none rounded-full border border-brand-line bg-surface px-2.5 py-1 text-xs font-medium text-brand">{inv.role === "admin" ? a.roleAdmin : a.roleMember}</span>
        </div>
        <div className="flex flex-col gap-6 p-6 sm:px-9 sm:pb-9 sm:pt-8">
          <AuthTitle eyebrow={a.inviteEyebrow} title={a.inviteTitle} lead={a.inviteLead(formatDate(inv.expiresAt))} />
          {error && !Object.keys(fieldErr).length && <AuthError>{errorMessage(error)}</AuthError>}
          <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
            <AuthField id="email" label={a.email} type="email" value={inv.email} readOnly className="agf-input block h-[46px] w-full rounded-[10px] border border-border bg-subtle px-3.5 text-sm text-muted" />
            <AuthField id="name" label={a.yourName} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={fieldErr.name} />
            <AuthField
              id="password"
              label={a.password}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fieldErr.password}
              hint={a.passwordRule}
              aria-describedby="password-strength"
            >
              <StrengthMeter id="password-strength" password={password} />
            </AuthField>
            <AuthField id="confirm" label={a.confirmPassword} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={fieldErr.confirm} />
            <AuthButton type="submit" loading={busy} className="mt-1.5" data-testid="accept-invitation">
              {a.createAccess}
            </AuthButton>
          </form>
        </div>
      </AuthCard>
    </AuthLayout>
  );
}
