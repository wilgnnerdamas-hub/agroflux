// Token da sessão do produto (contrato §16.1, decisão G7: Bearer no cabeçalho, sem cookie).
// Fica no sessionStorage: vale só nesta aba e some ao fechá-la. Nunca vai para a URL.
const KEY = "agroflux.session";
export const SESSION_EXPIRED_EVENT = "agroflux-session-expired";

export function getToken(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string) {
  try {
    window.sessionStorage.setItem(KEY, token);
  } catch {
    /* armazenamento indisponível: a sessão some ao recarregar */
  }
}

export function clearToken() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* nada a limpar */
  }
}
