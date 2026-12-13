// Ancoragem de um memo na Devnet, compartilhada pelo registro do recebível, pela confirmação do sacado e pela publicação.
// `key` identifica a ancoragem no store (a última assinatura enviada fica guardada nela).
//
// Pendência 12 (tarefas que sobrevivem a reinício e a falhas passageiras):
// - a assinatura é gravada no banco ANTES de a transação ir para a rede; assim, depois de uma queda, sabemos se já houve
//   envio e conferimos essa assinatura em vez de mandar outra (sem memo duplicado);
// - depois de um reinício sem assinatura gravada, nada foi enviado: a tarefa envia normalmente;
// - falha passageira (RPC fora do ar ou prazo esgotado) é repetida sozinha, com espera, antes de virar falha para o usuário.
import type { Store } from "../store.js";
import { ChainFailure, type ChainGateway, type Confirmed } from "./solana.js";
import type { ChainErrorCode } from "../types.js";

const RESUME_POLL_MS = 2_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface AnchorRetry {
  /** Tentativas no total (1 = sem repetição). */
  attempts: number;
  /** Espera antes de cada nova tentativa (a última posição vale para as seguintes). */
  backoffMs: number[];
}

// Prazo de cada tentativa (60 s) + 30 s de espera: o blockhash da tentativa anterior já venceu quando reenviamos.
export const DEFAULT_ANCHOR_RETRY: AnchorRetry = { attempts: 3, backoffMs: [15_000, 30_000] };
const RETRYABLE: ChainErrorCode[] = ["RPC_UNAVAILABLE", "TIMEOUT"];

// Acompanha uma assinatura já enviada até o prazo. null se não confirmou.
async function pollSignature(chain: ChainGateway, signature: string, timeoutMs: number): Promise<Confirmed | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const confirmed = await chain.checkSignature(signature).catch(() => null);
    if (confirmed || Date.now() >= deadline) return confirmed;
    await sleep(Math.min(RESUME_POLL_MS, Math.max(0, deadline - Date.now())));
  }
}

/**
 * Leva o memo até confirmado. Com `resume` (reinício do servidor), a assinatura já gravada é acompanhada até o prazo
 * antes de qualquer reenvio. Lança ChainFailure quando desiste (com a última assinatura, se houver).
 */
export async function anchor(
  store: Store,
  chain: ChainGateway,
  key: string,
  memo: string,
  timeoutMs: number,
  { resume = false, retry = DEFAULT_ANCHOR_RETRY }: { resume?: boolean; retry?: AnchorRetry } = {},
): Promise<Confirmed> {
  for (let attempt = 1; ; attempt++) {
    try {
      // Uma tentativa anterior (ou de antes do reinício) pode ter entrado na rede depois: confere antes de enviar outra.
      const previous = store.getSubmission(key);
      if (previous) {
        const landed = resume && attempt === 1 ? await pollSignature(chain, previous, timeoutMs) : await chain.checkSignature(previous).catch(() => null);
        if (landed) return landed;
      }
      return await chain.sendMemo(memo, {
        timeoutMs,
        onSubmitted: async (sig) => {
          store.putSubmission(key, sig);
          await store.flush(); // gravado antes do envio
        },
      });
    } catch (e) {
      const f = e instanceof ChainFailure ? e : null;
      if (!f || !RETRYABLE.includes(f.code) || attempt >= retry.attempts) throw e;
      await sleep(retry.backoffMs[Math.min(attempt - 1, retry.backoffMs.length - 1)] ?? 0);
    }
  }
}
