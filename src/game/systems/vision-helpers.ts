import type { GameState } from '../state/types';

/** Aliados ativos que compartilham visão com a facção. */
export function alliancesWithVision(s: GameState, p: number): number[] {
  const out: number[] = [];
  for (const al of s.alliances) {
    if (al.status !== 'active' || !al.sharedVision) continue;
    if (al.members[0] === p) out.push(al.members[1]);
    else if (al.members[1] === p) out.push(al.members[0]);
  }
  return out;
}
