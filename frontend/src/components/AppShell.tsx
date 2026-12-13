"use client";

import { PageLoading } from "@/components/PageLoader";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { AGROFLUX_COLORS, AgroFluxLogo } from "./AgroFluxLogo";
import { api, API_MODE } from "@/lib/api";
import { useI18n, type Locale } from "@/lib/i18n";
import { PRODUCT } from "@/lib/env";
import { roleFromPath, useRole } from "@/lib/role";
import { homeFor, useSession } from "@/lib/session";
import type { OrgKind } from "@/lib/types";
import { UserMenu } from "./auth/UserMenu";
import { DemoStrip } from "./DemoNotice";
import { cx } from "./ui";

type Conn = "checking" | "ok" | "down" | "mock";

const WRAP = "mx-auto w-full max-w-[1200px] px-4 sm:px-8 lg:px-14";

/** "● Solana Devnet": ponto pulsando quando o backend e a rede respondem; o detalhe fica no title e para leitores de tela. */
function ConnectionDot() {
  const { t } = useI18n();
  const [conn, setConn] = useState<Conn>(API_MODE === "mock" ? "mock" : "checking");
  const [lowBalance, setLowBalance] = useState(false);

  useEffect(() => {
    if (API_MODE === "mock") return;
    let alive = true;
    const check = async () => {
      try {
        const h = await api.health();
        if (!alive) return;
        setConn(h.status === "ok" ? "ok" : "down");
        const bal = h.solana?.feePayerBalanceLamports;
        setLowBalance(bal != null && bal < 10_000_000); // < 0,01 SOL
      } catch {
        if (alive) setConn("down");
      }
    };
    void check();
    const timer = setInterval(check, 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const label = { checking: t.shell.backendChecking, ok: t.shell.backendOk, down: t.shell.backendDown, mock: t.shell.backendMock }[conn];
  const text = `${t.shell.devnetLabel} · ${label}${lowBalance ? ` · ${t.shell.lowBalance}` : ""}`;
  const color = conn === "ok" ? (lowBalance ? "bg-amber" : "bg-brand") : conn === "down" ? "bg-bad" : "bg-empty";
  return (
    <span className="inline-flex items-center gap-2 px-1 text-xs text-muted" title={text}>
      <span className={cx("h-1.5 w-1.5 rounded-full", color, conn === "ok" && !lowBalance && "agf-pulse")} aria-hidden />
      <span className="hidden lg:inline">{t.shell.devnetLabel}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

export function LanguageToggle() {
  const { locale, setLocale, t } = useI18n();
  const opts: { v: Locale; label: string }[] = [
    { v: "pt", label: "PT" },
    { v: "en", label: "EN" },
  ];
  return (
    <div role="group" aria-label={t.shell.language} className="inline-flex rounded-full border border-border bg-surface p-0.5">
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => setLocale(o.v)}
          aria-pressed={locale === o.v}
          className={cx("rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors", locale === o.v ? "bg-ink text-white" : "text-muted hover:text-ink")}
          data-testid={`lang-${o.v}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Brand({ alwaysText }: { alwaysText?: boolean }) {
  // Logo oficial "Traço" (13/12): lockup no cabeçalho; no celular estreito, só a folha.
  return (
    <Link href="/" className="flex shrink-0 items-center text-ink" aria-label="AgroFlux">
      <AgroFluxLogo variant="lockup" size={32} color={AGROFLUX_COLORS.green} className={alwaysText ? undefined : "hidden sm:block"} aria-hidden />
      {!alwaysText && <AgroFluxLogo variant="mark" size={32} color={AGROFLUX_COLORS.green} className="sm:hidden" aria-hidden />}
    </Link>
  );
}

function MockBanner() {
  const { t } = useI18n();
  if (API_MODE !== "mock") return null;
  return <div className="bg-warn px-4 py-1.5 text-center text-xs font-medium text-white">{t.shell.mockBanner}</div>;
}

// Landing: cabeçalho leve (logo, Transparência, idioma) e página de largura total.
function LandingShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="lp flex min-h-screen flex-col">
      <MockBanner />
      <DemoStrip />
      <header className="border-b border-border bg-surface">
        <div className={cx(WRAP, "flex items-center gap-6 py-3")}>
          <Brand alwaysText />
          <nav aria-label="Principal" className="flex items-center gap-4">
            <Link href="/verificar" className="hidden rounded-md px-1 py-1 text-sm text-muted hover:text-ink sm:inline">
              {t.shell.navVerify}
            </Link>
            <Link href="/transparencia" className="rounded-md px-1 py-1 text-sm text-muted hover:text-ink">
              {t.shell.navTransparency}
            </Link>
          </nav>
          <span className="ml-auto">
            <LanguageToggle />
          </span>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}

// Página pública do sacado (/confirmar/[token]): sem navegação interna.
function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <DemoStrip width="max-w-xl" />
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-xl items-center gap-2 px-4">
          <Brand />
          <span className="ml-auto flex items-center gap-2">
            <LanguageToggle />
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}

// ---------- Produto (fora da demo, §16) ----------

/** Telas de acesso: trazem o próprio layout (painel da marca). */
const AUTH_PATHS = ["/entrar", "/convite/", "/conta/2fa"];
/** Páginas públicas também no produto. */
// "Transparência" mostra as carteiras e os números da demo: no produto fica fora do menu e só a AgroFlux abre (F26).
const PUBLIC_PATHS = ["/verificar", "/confirmar/"];

/** Áreas de cada tipo de empresa. "Minha conta" vale para todas. */
function allowedFor(kind: OrgKind, pathname: string): boolean {
  if (pathname.startsWith("/conta")) return true;
  if (kind === "platform") return true;
  if (kind === "funder") return pathname.startsWith("/financiador");
  return pathname.startsWith("/distribuidor") || pathname.startsWith("/recebiveis");
}

function Loading() {
  const { t } = useI18n();
  return (
    <div className="min-h-screen" role="status">
      <span className="sr-only">{t.auth.loading}</span>
      <PageLoading />
    </div>
  );
}

/** Sem sessão: /entrar (com volta). 2FA pendente: /conta/2fa. Área de outro tipo de empresa: a tela inicial da sua. */
function ProductGate({ pathname, children }: { pathname: string; children: React.ReactNode }) {
  const router = useRouter();
  const { status, me, signedOut } = useSession();
  const target =
    status === "anonymous"
      ? pathname === "/" || signedOut
        ? "/entrar"
        : `/entrar?next=${encodeURIComponent(pathname)}`
      : status === "ready" && me
        ? me.mfaSetupRequired
          ? "/conta/2fa"
          : pathname === "/" || !allowedFor(me.organization.kind, pathname)
            ? homeFor(me)
            : null
        : null;
  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);
  if (status !== "ready" || target) return <Loading />;
  return <>{children}</>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname.startsWith("/confirmar/")) return <PublicShell>{children}</PublicShell>;
  if (PRODUCT) {
    if (AUTH_PATHS.some((p) => pathname.startsWith(p))) return <>{children}</>;
    if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) return <MainShell pathname={pathname}>{children}</MainShell>;
    return (
      <ProductGate pathname={pathname}>
        <MainShell pathname={pathname}>{children}</MainShell>
      </ProductGate>
    );
  }
  if (pathname === "/") return <LandingShell>{children}</LandingShell>;
  return <MainShell pathname={pathname}>{children}</MainShell>;
}

function MainShell({ pathname, children }: { pathname: string; children: React.ReactNode }) {
  const { t } = useI18n();
  const { role: storedRole, distributorName, funderName } = useRole();
  const { status } = useSession();

  const role = roleFromPath(pathname) ?? storedRole;
  const nav =
    role === "distributor"
      ? [
          { href: "/distribuidor", label: t.shell.navReceivables, active: pathname === "/distribuidor" || (pathname.startsWith("/recebiveis/") && pathname !== "/recebiveis/novo") },
          { href: "/recebiveis/novo", label: t.shell.navNew, active: pathname === "/recebiveis/novo" },
        ]
      : role === "funder"
        ? [
            { href: "/financiador", label: t.shell.navMarket, active: pathname === "/financiador" || pathname.startsWith("/financiador/recebiveis") },
            { href: "/financiador/carteira", label: t.shell.navPortfolio, active: pathname === "/financiador/carteira" },
          ]
        : role === "admin"
          ? [
              { href: "/admin", label: t.shell.navAdmin, active: pathname === "/admin" },
              ...(PRODUCT ? [{ href: "/admin/empresas", label: t.auth.companies, active: pathname.startsWith("/admin/empresas") }] : []),
            ]
          : [];
  nav.push({ href: "/verificar", label: t.shell.navVerify, active: pathname === "/verificar" });
  if (!PRODUCT) nav.push({ href: "/transparencia", label: t.shell.navTransparency, active: pathname === "/transparencia" });

  return (
    <div className="flex min-h-screen flex-col">
      <MockBanner />
      <DemoStrip />
      <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
        <div className={cx(WRAP, "flex flex-wrap items-stretch gap-x-3 sm:h-16 sm:flex-nowrap sm:gap-8")}>
          <span className="flex h-14 items-center sm:h-auto">
            <Brand />
          </span>
          <nav
            aria-label="Principal"
            className="order-last -mx-1 flex h-11 w-full min-w-0 gap-5 overflow-x-auto border-t border-divider px-1 [scrollbar-width:none] sm:order-none sm:h-auto sm:w-auto sm:flex-1 sm:gap-6 sm:border-0"
          >
            {nav.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={n.active ? "page" : undefined}
                className={cx(
                  "relative flex shrink-0 items-center whitespace-nowrap text-sm transition-colors",
                  n.active
                    ? "font-medium text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-brand"
                    : "text-muted hover:text-ink",
                )}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex h-14 shrink-0 items-center gap-1.5 sm:ml-0 sm:h-auto sm:gap-3">
            <ConnectionDot />
            {PRODUCT && status === "ready" && <UserMenu />}
            {PRODUCT && status === "anonymous" && (
              <Link href="/entrar" className="rounded-full border border-border px-3 py-1 text-xs font-medium text-ink hover:border-ink">
                {t.auth.signIn}
              </Link>
            )}
            {!PRODUCT && role && (
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-1 text-xs text-muted transition-colors hover:border-ink hover:text-ink sm:px-3"
                title={t.shell.switchProfile}
                data-testid="role-chip"
              >
                <span className="hidden font-medium text-ink md:inline">{role === "distributor" ? distributorName : role === "funder" ? funderName : t.shell.roleAdmin}</span>
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />
                <span className="sr-only">{t.shell.switchProfile}</span>
              </Link>
            )}
            <LanguageToggle />
          </div>
        </div>
      </header>
      <main className={cx(WRAP, "flex-1 py-8 lg:py-12")}>{children}</main>
    </div>
  );
}
