"use client";

// Guarda das páginas do produto: sem sessão, leva para /entrar e volta depois (contrato §16.1).
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { PRODUCT } from "@/lib/env";
import { useSession } from "@/lib/session";

/** true quando há sessão (ou na demo, que não tem login). */
export function useRequireSession(): boolean {
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (PRODUCT && status === "anonymous") router.replace(`/entrar?next=${encodeURIComponent(pathname)}`);
  }, [status, pathname, router]);
  return !PRODUCT || status === "ready";
}
