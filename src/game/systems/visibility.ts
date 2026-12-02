// Visibilidade: o que cada facção sabe sobre cada território. Bots usam a
// mesma regra, então não recebem informação oculta.
import { alliancesWithVision } from './vision-helpers';
import type { Game } from '../engine/core';

/** Conjunto de territórios com informação completa para a facção. */
export function visibleSet(game: Game, p: number): Set<number> {
  const s = game.state;
  const eyes = new Set<number>([p, ...alliancesWithVision(s, p)]);
  const vis = new Set<number>();
  for (const t of game.map.playable) {
    const o = s.terr[t].owner;
    if (o >= 0 && eyes.has(o)) {
      vis.add(t);
      for (const l of game.map.links[t]) vis.add(l.to);
    }
  }
  return vis;
}

export function canSee(game: Game, p: number, t: number): boolean {
  const s = game.state;
  const o = s.terr[t].owner;
  if (o === p) return true;
  if (o < 0) return true; // neutros não escondem nada
  const eyes = new Set<number>([p, ...alliancesWithVision(s, p)]);
  if (eyes.has(o)) return true;
  for (const l of game.map.links[t]) {
    const lo = s.terr[l.to].owner;
    if (lo >= 0 && eyes.has(lo)) return true;
  }
  return false;
}
