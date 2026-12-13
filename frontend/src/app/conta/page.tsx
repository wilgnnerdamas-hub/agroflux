"use client";

// Minha conta (produto, §16): perfil, 2FA, troca de senha e, para administradores, a equipe da empresa.
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ShieldCheck, ShieldAlert } from "lucide-react";
import { api, toApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import type { User } from "@/lib/types";
import { Alert, Badge, Button, Card, CardTitle, DescList, PageHeader } from "@/components/ui";
import { AuthField, StrengthMeter } from "@/components/auth/AuthKit";
import { InviteForm } from "@/components/auth/InviteForm";

function PasswordCard() {
  const { t, errorMessage } = useI18n();
  const a = t.auth;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (next.length < 12) fe.newPassword = a.tooShort;
    else if (next !== confirm) fe.confirm = a.mismatch;
    setFieldErr(fe);
    setOk(false);
    if (Object.keys(fe).length) return;
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      setOk(true);
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      const ae = toApiError(err);
      setFieldErr(ae.fieldErrors ?? {});
      setError(ae);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>{a.changePassword}</CardTitle>
      <form className="mt-4 grid max-w-md gap-4" onSubmit={submit} noValidate>
        <AuthField id="current" label={a.currentPassword} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={fieldErr.currentPassword} />
        <AuthField id="new" label={a.newPassword} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={fieldErr.newPassword} hint={a.passwordRule}>
          <StrengthMeter id="new-strength" password={next} />
        </AuthField>
        <AuthField id="confirm" label={a.confirmPassword} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={fieldErr.confirm} />
        {error && !Object.keys(fieldErr).length && <Alert tone="bad">{errorMessage(error)}</Alert>}
        {ok && <Alert tone="ok">{a.passwordChanged}</Alert>}
        <div>
          <Button type="submit" loading={busy}>
            {a.savePassword}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function TeamCard({ meId }: { meId: string }) {
  const { t, errorMessage } = useI18n();
  const a = t.auth;
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const load = useCallback(() => {
    api
      .listOrgUsers()
      .then((r) => setUsers(r.items))
      .catch((e) => setError(toApiError(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <Card>
      <CardTitle>{a.team}</CardTitle>
      <p className="mt-1 text-sm text-muted">{a.teamLead}</p>
      {error && <Alert tone="bad" className="mt-4">{errorMessage(error)}</Alert>}
      <ul className="mt-4 divide-y divide-divider rounded-[10px] border border-border">
        {users === null && !error && <li className="px-4 py-3 text-sm text-muted">{a.loading}</li>}
        {users?.length === 0 && <li className="px-4 py-3 text-sm text-muted">{a.noPending}</li>}
        {users?.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-ink text-xs font-semibold text-[#9dc0ac]" aria-hidden>
              {u.name.trim().slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {u.name} {u.id === meId && <span className="font-normal text-faint">({a.you})</span>}
              </p>
              <p className="truncate text-xs text-muted">{u.email}</p>
            </div>
            <Badge tone={u.mfaEnabled ? "ok" : "neutral"}>{u.mfaEnabled ? `2FA · ${a.mfaOn}` : `2FA · ${a.mfaOff}`}</Badge>
            <Badge>{u.role === "admin" ? a.roleAdmin : a.roleMember}</Badge>
          </li>
        ))}
      </ul>
      <div className="mt-5 border-t border-divider pt-5">
        <h3 className="mb-3 text-sm font-medium">{a.inviteSomeone}</h3>
        <InviteForm onDone={load} />
      </div>
    </Card>
  );
}

export default function AccountPage() {
  const { t } = useI18n();
  const a = t.auth;
  const { me } = useSession();
  if (!me) return null;
  const { user, organization } = me;
  return (
    <div className="space-y-6">
      <PageHeader title={a.account} subtitle={a.accountLead} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle>{a.profile}</CardTitle>
          <div className="mt-4">
            <DescList
              items={[
                { label: a.yourName, value: user.name },
                { label: a.email, value: user.email },
                { label: a.company, value: `${organization.name} · ${a.kindName[organization.kind]}` },
                { label: a.role, value: user.role === "admin" ? a.roleAdmin : a.roleMember },
                ...(user.lastLoginAt ? [{ label: a.lastLogin, value: formatDateTime(user.lastLoginAt) }] : []),
              ]}
            />
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-border bg-subtle px-4 py-3">
            <span className="flex items-center gap-2 text-sm">
              {user.mfaEnabled ? <ShieldCheck className="h-4 w-4 text-brand" aria-hidden /> : <ShieldAlert className="h-4 w-4 text-amber" aria-hidden />}
              {a.mfaStatus}: <strong className="font-medium">{user.mfaEnabled ? a.mfaOn : a.mfaOff}</strong>
            </span>
            {!user.mfaEnabled && (
              <Link href="/conta/2fa" className="text-sm font-medium text-brand hover:text-ink">
                {a.mfaEnable}
              </Link>
            )}
          </div>
        </Card>
        <PasswordCard />
      </div>
      {user.role === "admin" && <TeamCard meId={user.id} />}
    </div>
  );
}
