"use client";

// Sessão do produto (contrato §16). Na demo não há login: o provedor fica inerte e `useSession()` responde "demo".
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";
import { PRODUCT } from "./env";
import { clearToken, getToken, SESSION_EXPIRED_EVENT, setToken } from "./token";
import type { Me, Session } from "./types";

export type SessionStatus = "demo" | "loading" | "anonymous" | "ready";

interface SessionCtx {
  status: SessionStatus;
  me: Me | null;
  /** true quando a sessão caiu por vencimento ou revogação (mensagem na tela de entrada). */
  expired: boolean;
  /** true depois de "Sair": a entrada não guarda a página de volta. */
  signedOut: boolean;
  signIn: (s: Session) => void;
  update: (me: Me) => void;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionCtx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>(PRODUCT ? "loading" : "demo");
  const [me, setMe] = useState<Me | null>(null);
  const [expired, setExpired] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    if (!PRODUCT) return;
    let alive = true;
    if (!getToken()) {
      setStatus("anonymous");
    } else {
      api
        .me()
        .then((m) => {
          if (!alive) return;
          setMe(m);
          setStatus("ready");
        })
        .catch(() => {
          if (!alive) return;
          clearToken();
          setStatus("anonymous");
        });
    }
    const onExpired = () => {
      setMe(null);
      setExpired(true);
      setStatus("anonymous");
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => {
      alive = false;
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    };
  }, []);

  const signIn = useCallback((s: Session) => {
    setToken(s.token);
    setMe({ user: s.user, organization: s.organization, mfaSetupRequired: s.mfaSetupRequired });
    setExpired(false);
    setSignedOut(false);
    setStatus("ready");
  }, []);

  const update = useCallback((m: Me) => setMe(m), []);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* a sessão pode já ter vencido; o token sai daqui de qualquer jeito */
    }
    clearToken();
    setMe(null);
    setExpired(false);
    setSignedOut(true);
    setStatus("anonymous");
  }, []);

  const value = useMemo(() => ({ status, me, expired, signedOut, signIn, update, signOut }), [status, me, expired, signedOut, signIn, update, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSession fora do SessionProvider");
  return ctx;
}

/** Tela inicial de cada tipo de empresa depois de entrar. */
export function homeFor(me: Me): string {
  if (me.mfaSetupRequired) return "/conta/2fa";
  if (me.organization.kind === "funder") return "/financiador";
  if (me.organization.kind === "platform") return "/admin";
  return "/distribuidor";
}

/** Destino seguro depois do login: só caminhos internos, nunca outra origem. */
export function safeNext(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/entrar")) return null;
  return next;
}
