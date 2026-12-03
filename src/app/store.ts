// Estado da interface (seleção, modos, preferências) num armazenamento
// mínimo compatível com useSyncExternalStore.
import { useSyncExternalStore } from 'react';
import type { Graphics } from './perf';

export function createStore<T extends object>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      for (const f of subs) f();
    },
    subscribe(fn: () => void) {
      subs.add(fn);
      return () => { subs.delete(fn); };
    },
  };
}

export type Store<T extends object> = ReturnType<typeof createStore<T>>;

export function useStore<T extends object, R>(store: Store<T>, sel: (s: T) => R): R {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()), () => sel(store.get()));
}

// ------------------------------------------------------------ preferências

/** O que fica à vista durante a partida (botões de esconder). */
export interface HudPrefs {
  chronicle: boolean;
  legend: boolean;
  minimap: boolean;
  power: boolean;
  /** população e estabilidade na barra superior */
  stats: boolean;
  /** painel "Sua casa" quando nenhum território está selecionado */
  overview: boolean;
}

export const HUD_ALL: HudPrefs = { chronicle: true, legend: true, minimap: true, power: true, stats: true, overview: true };
export const HUD_NONE: HudPrefs = { chronicle: false, legend: false, minimap: false, power: false, stats: false, overview: false };

function narrowScreen(): boolean {
  try {
    return window.innerWidth <= 760;
  } catch {
    return false;
  }
}

export interface Prefs {
  reducedMotion: boolean;
  sound: boolean;
  volume: number;
  showLabels: boolean;
  tutorialDone: boolean;
  hud: HudPrefs;
  /** qualidade gráfica: automático, leve (PC fraco) ou completo */
  graphics: Graphics;
}

const PREFS_KEY = 'dominatus.prefs.v1';

function systemReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function loadPrefs(): Prefs {
  const base: Prefs = { reducedMotion: systemReducedMotion(), sound: true, volume: 0.5, showLabels: true, tutorialDone: false, graphics: 'auto', hud: { ...HUD_ALL, overview: !narrowScreen() } };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Prefs>;
      return { ...base, ...saved, hud: { ...base.hud, ...(saved.hud ?? {}) } };
    }
  } catch {
    /* armazenamento indisponível: usa o padrão */
  }
  return base;
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* sem armazenamento: as preferências valem só nesta sessão */
  }
}

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as T) } : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* ignora */
  }
}
