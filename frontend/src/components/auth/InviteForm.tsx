"use client";

// Gera um link de convite (contrato §16.2). Sem provedor de e-mail (G8): quem convida copia o link e envia.
import { useState, type FormEvent } from "react";
import { api, toApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { InvitationLink, UserRole } from "@/lib/types";
import { Alert, Button, CopyButton } from "@/components/ui";
import { authInput } from "./AuthKit";

export function InviteForm({ orgId, defaultRole = "member", fixedRole, onDone }: { orgId?: string; defaultRole?: UserRole; fixedRole?: boolean; onDone?: () => void }) {
  const { t, errorMessage } = useI18n();
  const a = t.auth;
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>(defaultRole);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<InvitationLink | null>(null);
  const [error, setError] = useState<{ code: string; message: string; fieldErrors?: Record<string, string> } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setLink(null);
    try {
      const r = orgId ? await api.adminInviteToOrganization(orgId, email.trim(), role) : await api.inviteOrgUser(email.trim(), role);
      setLink(r);
      setEmail("");
      onDone?.();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-2.5" onSubmit={submit}>
        <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
          <label htmlFor={`inv-email-${orgId ?? "own"}`} className="text-[13px] font-medium">
            {a.inviteEmail}
          </label>
          <input
            id={`inv-email-${orgId ?? "own"}`}
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInput}
            aria-invalid={error?.fieldErrors?.email ? true : undefined}
          />
        </div>
        {!fixedRole && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`inv-role-${orgId ?? "own"}`} className="text-[13px] font-medium">
              {a.inviteRole}
            </label>
            <select id={`inv-role-${orgId ?? "own"}`} value={role} onChange={(e) => setRole(e.target.value as UserRole)} className={`${authInput} w-auto pr-8`}>
              <option value="member">{a.roleMember}</option>
              <option value="admin">{a.roleAdmin}</option>
            </select>
          </div>
        )}
        <Button type="submit" loading={busy} className="min-h-[46px]">
          {a.generateLink}
        </Button>
      </form>
      {error && <Alert tone="bad">{error.fieldErrors?.email ?? errorMessage(error)}</Alert>}
      {link && (
        <Alert tone="ok" title={`${a.linkReady} ${formatDate(link.expiresAt)}.`}>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-xs" data-testid="invitation-url">
              {link.invitationUrl}
            </code>
            <CopyButton value={link.invitationUrl} label={a.copyLink} />
          </div>
          <p className="mt-2 text-xs text-muted">{a.linkOnce}</p>
        </Alert>
      )}
    </div>
  );
}
