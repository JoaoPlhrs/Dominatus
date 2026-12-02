// Contexto compartilhado pela interface da partida.
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { LocalHost } from '../app/host';
import type { Prefs, Store } from '../app/store';
import type { Command } from '../game/engine/commands';
import type { Game, Result } from '../game/engine/core';
import type { MapView } from '../render/mapview';

export type PanelId = 'none' | 'diplomacy' | 'chronicle' | 'menu' | 'help';

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'bad' | 'warn';
  territory?: number;
  disputeId?: string;
  until: number;
}

export interface UIState {
  selected: number;
  mode: 'normal' | 'dispute' | 'trade';
  disputeTarget: number;
  sectorId: string;
  commit: number;
  tradeFrom: number;
  panel: PanelId;
  toasts: Toast[];
  hover: number;
  hoverX: number;
  hoverY: number;
  /** disputa destacada no painel lateral (por aviso) */
  focusDispute: string;
}

export const initialUI: UIState = {
  selected: -1,
  mode: 'normal',
  disputeTarget: -1,
  sectorId: '',
  commit: 0,
  tradeFrom: -1,
  panel: 'none',
  toasts: [],
  hover: -1,
  hoverX: 0,
  hoverY: 0,
  focusDispute: '',
};

export interface GameCtx {
  host: LocalHost;
  game: Game;
  view: { current: MapView | null };
  ui: Store<UIState>;
  prefs: Store<Prefs>;
  act: (cmd: Command) => Result;
  toast: (text: string, tone?: Toast['tone'], extra?: Partial<Toast>) => void;
  newMatch: () => void;
  toMenu: () => void;
}

export const Ctx = createContext<GameCtx | null>(null);

export function useGame(): GameCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('Contexto da partida ausente');
  return c;
}

/** Re-renderiza o componente ~10 vezes por segundo enquanto o jogo corre. */
export function useTick(): number {
  const { host } = useGame();
  return useSyncExternalStore(host.subscribe, host.getVersion, host.getVersion);
}
