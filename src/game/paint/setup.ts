// Configuração do PaintWar a partir das opções do menu (as mesmas do modo
// clássico, mais a meta de terra e as tribos).
import type { MatchSettings } from '../state/types';
import { PAINT } from './rules';
import type { PaintSettings } from './types';

export const PAINT_GOALS = [0.5, 0.6, 0.7, 0.8, 0.9];
export const DEFAULT_TRIBES = 10;

export function paintSettingsFrom(s: MatchSettings): PaintSettings {
  return {
    mapId: s.mapId,
    seed: s.seed,
    bots: s.bots,
    tribes: s.tribes ?? DEFAULT_TRIBES,
    difficulty: s.difficulty,
    goal: s.paintGoal ?? PAINT.victory.goal,
    timeLimitMin: s.timeLimitMin,
    humanName: s.humanName,
    humanStyle: s.humanStyle,
    seats: s.seats?.map((x) => ({ name: x.name, style: x.style })),
  };
}
