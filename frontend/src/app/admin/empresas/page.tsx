"use client";

// Empresas (produto, §16.2): a AgroFlux cadastra a empresa e convida o primeiro administrador. Sem cadastro público.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Building2, Plus, UserPlus } from "lucide-react";
import { api, toApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import type { Organization, OrgFunderType, OrgKind } from "@/lib/types";
import { Alert, Badge, Button, Card, cx, EmptyState, ErrorState, LoadingBlock, PageHeader } from "@/components/ui";
import { AuthField, authInput } from "@/components/auth/AuthKit";
import { InviteForm } from "@/components/auth/InviteForm";

function NewCompanyForm({ onCreated, onCancel }: { onCreated: (o: Organization) => void; onCancel: () => void }) {
  const { t, errorMessage } = useI18n();
  const a = t.auth;
  const [kind, setKind] = useState<OrgKind>("distributor");
  const [name, setName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [funderType, setFunderType] = useState<OrgFunderType>("fidc");
  const [busy, setBusy] = useState(false);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErr({});
    try {
      const digits = taxId.replace(/\D/g, "");
      const o = await api.adminCreateOrganization({
        kind,
        name: name.trim(),
        ...(digits ? { taxId: digits } : {}),
        ...(kind === "funder" ? { funderType } : {}),
      });
      onCreated(o);
    } catch (err) {
      const ae = toApiError(err);
      setFieldErr(ae.fieldErrors ?? {});
      setError(ae);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="agf-rise">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="org-kind" className="text-[13px] font-medium">
            {a.companyKind}
          </label>
          <select id="org-kind" value={kind} onChange={(e) => setKind(e.target.value as OrgKind)} className={authInput}>
            {(["distributor", "funder", "platform"] as OrgKind[]).map((k) => (
              <option key={k} value={k}>
                {a.kindName[k]}
              </option>
            ))}
          </select>
        </div>
        {kind === "funder" ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="org-ftype" className="text-[13px] font-medium">
              {a.funderType}
            </label>
            <select id="org-ftype" value={funderType} onChange={(e) => setFunderType(e.target.value as OrgFunderType)} className={authInput}>
              {(["fidc", "bank", "cooperative", "other"] as OrgFunderType[]).map((f) => (
                <option key={f} value={f}>
                  {a.funderTypes[f]}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span className="hidden sm:block" />
        )}
        <AuthField id="org-name" label={a.companyName} value={name} onChange={(e) => setName(e.target.value)} error={fieldErr.name} required />
        <AuthField id="org-tax" label={a.taxId} inputMode="numeric" value={taxId} onChange={(e) => setTaxId(e.target.value)} error={fieldErr.taxId} hint={a.taxIdHint} />
        {error && !Object.keys(fieldErr).length && (
          <Alert tone="bad" className="sm:col-span-2">
            {errorMessage(error)}
          </Alert>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" loading={busy}>
            {a.create}
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            {a.cancel}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function CompaniesPage() {
  const { t, errorMessage } = useI18n();
  const a = t.auth;
  const { me } = useSession();
  const [orgs, setOrgs] = useState<Organization[] | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [inviting, setInviting] = useState<string | null>(null);
  const [filter, setFilter] = useState<OrgKind | "all">("all");

  const load = useCallback(() => {
    setError(null);
    api
      .adminOrganizations()
      .then((r) => setOrgs(r.items))
      .catch((e) => setError(toApiError(e)));
  }, []);
  useEffect(load, [load]);

  const canManage = me?.organization.kind === "platform" && me.user.role === "admin";
  const visible = (orgs ?? []).filter((o) => filter === "all" || o.kind === filter);
  const filters: { k: OrgKind | "all"; label: string }[] = [
    { k: "all", label: a.filterAllCompanies },
    { k: "distributor", label: a.kindPlural.distributor },
    { k: "funder", label: a.kindPlural.funder },
    { k: "platform", label: a.kindPlural.platform },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={a.companies}
        subtitle={a.companiesLead}
        actions={
          canManage && !creating ? (
            <Button onClick={() => setCreating(true)} data-testid="new-company">
              <Plus className="h-4 w-4" aria-hidden />
              {a.newCompany}
            </Button>
          ) : undefined
        }
      />
      {creating && (
        <NewCompanyForm
          onCancel={() => setCreating(false)}
          onCreated={(o) => {
            setCreating(false);
            setFilter("all");
            setOrgs((prev) => [...(prev ?? []), o]);
            setInviting(o.id);
          }}
        />
      )}
      {orgs && orgs.length > 0 && (
        <div role="group" aria-label={a.filterCompanies} className="flex flex-wrap gap-2">
          {filters.map((f) => {
            const on = filter === f.k;
            const n = f.k === "all" ? orgs.length : orgs.filter((o) => o.kind === f.k).length;
            return (
              <button
                key={f.k}
                type="button"
                onClick={() => setFilter(f.k)}
                aria-pressed={on}
                className={cx(
                  "inline-flex min-h-9 items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors duration-[250ms]",
                  on ? "border-ink bg-ink text-white" : "border-border bg-surface text-muted hover:border-ink hover:text-ink",
                )}
                data-testid={`org-filter-${f.k}`}
              >
                {f.label}
                <span className={cx("font-mono text-[11px]", on ? "text-white/70" : "text-faint")}>{n}</span>
              </button>
            );
          })}
        </div>
      )}
      {error ? (
        <ErrorState message={errorMessage(error)} onRetry={load} />
      ) : orgs === null ? (
        <Card>
          <LoadingBlock />
        </Card>
      ) : orgs.length === 0 ? (
        <EmptyState icon={<Building2 className="h-6 w-6" aria-hidden />} title={a.noCompanies} />
      ) : visible.length === 0 ? (
        <EmptyState icon={<Building2 className="h-6 w-6" aria-hidden />} title={a.noCompaniesFilter} />
      ) : (
        <section className="overflow-hidden rounded-[14px] border border-border bg-surface">
          <ul className="divide-y divide-divider">
            {visible.map((o) => (
              <li key={o.id} className="px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-ink text-xs font-semibold tracking-[0.04em] text-[#9dc0ac]" aria-hidden>
                    {o.name
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((w) => w[0]!.toUpperCase())
                      .join("")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{o.name}</p>
                    <p className="text-xs text-muted">
                      {o.taxId ? `CNPJ ${o.taxId.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")} · ` : ""}
                      {a.createdAt} {formatDate(o.createdAt)}
                    </p>
                  </div>
                  <Badge tone={o.kind === "funder" ? "chain" : o.kind === "platform" ? "neutral" : "brand"}>
                    {a.kindName[o.kind]}
                    {o.funderType ? ` · ${a.funderTypes[o.funderType]}` : ""}
                  </Badge>
                  {canManage && (
                    <Button variant="secondary" onClick={() => setInviting(inviting === o.id ? null : o.id)} aria-expanded={inviting === o.id}>
                      <UserPlus className="h-4 w-4" aria-hidden />
                      {a.inviteAdmin}
                    </Button>
                  )}
                </div>
                {inviting === o.id && (
                  <div className="agf-rise mt-4 rounded-[10px] border border-border bg-subtle p-4">
                    <InviteForm orgId={o.id} defaultRole="admin" />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
