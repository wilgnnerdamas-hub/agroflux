"use client";

// Menu da conta no cabeçalho do produto: empresa, pessoa, "Minha conta", "Empresas" (AgroFlux) e "Sair".
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Building2, ChevronDown, LogOut, UserRound } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export function UserMenu() {
  const { t } = useI18n();
  const a = t.auth;
  const router = useRouter();
  const { me, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (!me) return null;
  const isPlatformAdmin = me.organization.kind === "platform" && me.user.role === "admin";
  const item = "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm text-ink hover:bg-subtle";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={a.userMenu}
        className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-surface py-1 pl-1 pr-2.5 text-xs transition-colors hover:border-ink"
        data-testid="user-menu"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-[#9dc0ac]" aria-hidden>
          {me.user.name.trim().slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden max-w-[180px] truncate font-medium text-ink md:inline">{me.organization.name}</span>
        <ChevronDown className="h-3.5 w-3.5 text-muted" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="agf-rise absolute right-0 z-30 mt-2 w-64 rounded-xl border border-border bg-surface p-1.5 shadow-[0_12px_32px_-12px_rgba(22,32,27,0.25)]">
          <div className="border-b border-divider px-3 pb-2.5 pt-2">
            <p className="truncate text-sm font-medium">{me.user.name}</p>
            <p className="truncate text-xs text-muted">{me.user.email}</p>
            <p className="mt-1 truncate text-xs text-faint">
              {me.organization.name} · {me.user.role === "admin" ? a.roleAdmin : a.roleMember}
            </p>
          </div>
          <div className="pt-1.5">
            <Link role="menuitem" href="/conta" className={item} onClick={() => setOpen(false)}>
              <UserRound className="h-4 w-4 text-muted" aria-hidden />
              {a.account}
            </Link>
            {isPlatformAdmin && (
              <Link role="menuitem" href="/admin/empresas" className={item} onClick={() => setOpen(false)}>
                <Building2 className="h-4 w-4 text-muted" aria-hidden />
                {a.companies}
              </Link>
            )}
            <button
              role="menuitem"
              type="button"
              className={item}
              onClick={async () => {
                setOpen(false);
                await signOut();
                router.replace("/entrar");
              }}
              data-testid="sign-out"
            >
              <LogOut className="h-4 w-4 text-muted" aria-hidden />
              {a.signOut}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
