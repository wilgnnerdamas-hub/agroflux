"use client";
// Carregamento com a folha da marca (F28): a folha de agroflux-mark-animated.svg se desenha no centro da tela, sobre um véu
// translúcido, enquanto a página busca os dados. Só aparece depois de 0,3 s (telas rápidas não piscam) e some com
// esmaecimento. Traços copiados do arquivo da marca, sem alteração; o ciclo é 2,8 s (o arquivo original usa 7 s).
import { useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n";

// [caminho, espessura, atraso em segundos]
const LEAF: [string, number, number][] = [
  ["M74.4 9.7C73.6 9.7 71.3 9.7 69.8 9.8C68.3 9.9 66.8 10.1 65.3 10.3C63.8 10.6 62.3 10.9 60.8 11.3C59.3 11.7 57.9 12.2 56.4 12.7C55.0 13.2 53.6 13.8 52.2 14.4C50.8 15.0 49.4 15.7 48.1 16.4C46.8 17.2 45.4 17.9 44.1 18.8C42.9 19.6 41.6 20.5 40.4 21.4C39.1 22.3 37.9 23.3 36.8 24.3C35.6 25.3 34.5 26.4 33.4 27.5C32.3 28.6 31.3 29.8 30.3 31.0C29.4 32.3 28.4 33.5 27.6 34.9C26.8 36.2 26.0 37.6 25.3 39.0C24.6 40.4 24.0 41.9 23.5 43.4C23.0 44.8 22.6 46.4 22.3 47.9C21.9 49.4 21.7 51.0 21.5 52.5C21.3 54.1 21.3 55.6 21.2 57.2C21.2 58.8 21.3 60.3 21.4 61.8C21.5 63.4 21.7 64.9 22.0 66.4C22.2 68.0 22.5 69.5 22.8 71.0C23.2 72.4 23.7 74.2 24.0 75.4C24.3 76.5 24.6 77.5 24.8 77.9", 2.42, 0.00],
  ["M76.8 20.7C77.0 21.4 77.7 23.7 78.0 25.3C78.3 26.8 78.5 28.4 78.6 29.9C78.7 31.5 78.8 33.0 78.8 34.6C78.7 36.1 78.6 37.7 78.5 39.2C78.4 40.8 78.2 42.3 77.9 43.8C77.7 45.3 77.4 46.8 77.0 48.3C76.7 49.8 76.3 51.2 75.9 52.7C75.4 54.1 75.0 55.6 74.5 57.0C73.9 58.4 73.4 59.9 72.7 61.2C72.1 62.6 71.4 64.0 70.7 65.3C70.0 66.7 69.2 68.0 68.3 69.3C67.4 70.5 66.5 71.8 65.5 72.9C64.5 74.1 63.5 75.2 62.4 76.3C61.2 77.4 60.1 78.4 58.9 79.3C57.6 80.3 56.4 81.2 55.1 82.0C53.8 82.8 52.4 83.5 51.0 84.2C49.7 84.9 48.2 85.5 46.8 86.1C45.4 86.6 43.9 87.1 42.5 87.6C41.0 88.0 39.5 88.4 38.1 88.7C36.6 89.1 35.1 89.3 33.6 89.6C32.1 89.8 30.5 90.0 29.0 90.1C27.5 90.3 25.2 90.3 24.4 90.4", 2.42, 0.08],
  ["M67.0 16.7C66.2 16.8 63.8 17.3 62.3 17.8C60.7 18.3 59.2 18.8 57.7 19.4C56.2 20.0 54.7 20.6 53.3 21.4C51.9 22.1 50.5 22.9 49.1 23.8C47.8 24.6 46.5 25.6 45.2 26.6C43.9 27.6 42.7 28.7 41.6 29.8C40.5 30.9 39.4 32.2 38.4 33.4C37.4 34.7 36.5 36.0 35.6 37.4C34.8 38.8 34.1 40.2 33.4 41.6C32.7 43.1 32.1 44.6 31.6 46.1C31.1 47.6 30.7 49.2 30.3 50.7C30.0 52.3 29.7 53.9 29.5 55.4C29.3 57.0 29.2 58.6 29.1 60.2C29.1 61.8 29.1 63.4 29.2 65.0C29.3 66.6 29.5 68.3 29.8 69.8C30.0 71.3 30.5 73.2 30.7 73.9", 1.85, 0.32],
  ["M70.1 31.1C70.2 31.9 70.6 34.3 70.8 35.8C70.9 37.4 71.0 39.0 71.0 40.6C71.0 42.2 71.0 43.8 70.8 45.4C70.7 47.0 70.5 48.6 70.1 50.2C69.8 51.8 69.3 53.4 68.8 54.9C68.3 56.4 67.6 57.9 66.9 59.4C66.1 60.8 65.3 62.3 64.4 63.6C63.5 65.0 62.5 66.3 61.4 67.5C60.4 68.7 59.2 69.9 58.1 71.0C56.9 72.1 55.6 73.2 54.3 74.2C53.1 75.2 51.7 76.1 50.3 76.9C49.0 77.8 47.5 78.6 46.1 79.3C44.6 80.0 43.1 80.6 41.6 81.2C40.1 81.7 38.3 82.2 36.9 82.5C35.5 82.9 33.8 83.1 33.2 83.2", 2.15, 0.40],
  ["M63.2 25.0C62.7 25.1 61.2 25.6 60.3 26.0C59.3 26.4 58.4 26.9 57.5 27.3C56.6 27.8 55.7 28.3 54.9 28.9C54.0 29.4 53.2 30.0 52.4 30.6C51.5 31.2 50.7 31.8 50.0 32.5C49.2 33.1 48.1 34.1 47.7 34.5C47.3 34.9 47.5 34.7 47.5 34.8", 1.99, 0.64],
  ["M43.6 39.0C43.2 39.6 41.8 41.4 41.0 42.7C40.1 44.0 39.4 45.3 38.7 46.7C38.1 48.1 37.5 49.5 37.1 51.0C36.6 52.5 36.3 54.0 36.1 55.5C35.8 57.0 35.7 58.6 35.7 60.1C35.6 61.6 35.8 63.6 35.9 64.4", 1.99, 0.72],
  ["M63.8 40.8C63.7 41.6 63.4 44.0 63.1 45.6C62.7 47.2 62.3 48.8 61.7 50.3C61.2 51.9 60.6 53.4 59.9 54.9C59.2 56.4 58.4 57.8 57.6 59.2C56.7 60.6 55.7 62.0 54.7 63.2C53.6 64.5 52.5 65.7 51.2 66.8C50.0 67.9 48.7 68.9 47.3 69.9C45.9 70.8 44.4 71.6 43.0 72.3C41.6 73.0 39.4 73.7 38.7 73.9", 1.98, 0.64],
  ["M53.9 37.9C53.8 38.0 53.4 38.3 53.1 38.6C52.8 38.8 52.6 39.0 52.3 39.2C52.0 39.5 51.8 39.7 51.5 40.0C51.3 40.2 51.0 40.4 50.8 40.7C50.5 41.0 50.3 41.2 50.0 41.5C49.8 41.7 49.5 42.1 49.3 42.3C49.2 42.5 49.0 42.7 48.9 42.8", 1.77, 1.04],
  ["M48.2 43.8C48.1 44.0 47.6 44.6 47.4 45.0C47.1 45.5 46.9 45.9 46.6 46.3C46.4 46.8 46.2 47.2 46.0 47.7C45.8 48.1 45.6 48.6 45.4 49.0C45.2 49.5 45.1 50.0 44.9 50.4C44.8 50.9 44.6 51.5 44.6 51.7", 1.77, 0.96],
  ["M56.2 45.0C56.1 45.3 56.0 46.1 55.8 46.6C55.7 47.2 55.5 47.7 55.3 48.2C55.1 48.8 54.9 49.3 54.7 49.8C54.5 50.3 54.3 50.8 54.0 51.3C53.8 51.8 53.5 52.3 53.2 52.8C53.0 53.2 52.6 53.8 52.5 54.0", 1.9, 1.04],
  ["M51.5 55.4C51.4 55.6 50.9 56.2 50.6 56.6C50.3 56.9 50.0 57.3 49.7 57.7C49.4 58.0 49.0 58.4 48.7 58.7C48.4 59.1 48.0 59.4 47.7 59.8C47.4 60.1 47.0 60.4 46.6 60.8C46.3 61.1 45.8 61.5 45.5 61.7C45.3 61.9 45.1 62.1 45.1 62.1", 1.9, 0.96]
];

export function LeafMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden fill="none" stroke="currentColor" strokeLinecap="round">
      <g className="agf-leaf">
        {LEAF.map(([d, w, delay], i) => (
          <path key={i} d={d} strokeWidth={w} pathLength={1} style={{ animationDelay: `${delay}s` }} />
        ))}
      </g>
    </svg>
  );
}

// Quantas partes da tela estão carregando agora (várias podem pedir o véu ao mesmo tempo; ele aparece uma vez só).
let count = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Pede o véu de carregamento enquanto `active` for verdadeiro. */
export function usePageLoading(active = true) {
  useEffect(() => {
    if (!active) return;
    count++;
    emit();
    return () => {
      count--;
      emit();
    };
  }, [active]);
}

/** Atalho em JSX para usePageLoading. */
export function PageLoading() {
  usePageLoading(true);
  return null;
}

const SHOW_AFTER_MS = 300;
const FADE_MS = 300;

/** Véu único da aplicação (fica no layout). */
export function PageLoaderHost() {
  const { t } = useI18n();
  const loading = useSyncExternalStore(subscribe, () => count > 0, () => false);
  const [phase, setPhase] = useState<"off" | "on" | "leaving">("off");

  useEffect(() => {
    if (loading) {
      const id = setTimeout(() => setPhase("on"), SHOW_AFTER_MS);
      return () => clearTimeout(id);
    }
    setPhase((p) => (p === "on" ? "leaving" : "off"));
    const id = setTimeout(() => setPhase("off"), FADE_MS);
    return () => clearTimeout(id);
  }, [loading]);

  if (phase === "off") return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="page-loader"
      className={`agf-veil pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center gap-3.5 text-brand transition-opacity duration-300 ${phase === "leaving" ? "opacity-0" : "opacity-100"}`}
    >
      <LeafMark className="h-16 w-16 sm:h-[76px] sm:w-[76px]" />
      <p className="text-[13px] font-medium opacity-80">{t.common.loading}</p>
    </div>
  );
}
