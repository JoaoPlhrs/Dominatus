// Utilidades compartilhadas pelos sistemas: contexto, RNG determinístico,
// IDs, registro de eventos e relações entre facções.
import { RULES } from '../config/rules';
import type { GameMap } from '../map/graph';
import type { EventKind, GameState } from '../state/types';

export interface Game {
  map: GameMap;
  state: GameState;
}

export type Result = { ok: true; id?: string } | { ok: false; reason: string };

export const ok = (id?: string): Result => ({ ok: true, id });
export const fail = (reason: string): Result => ({ ok: false, reason });

/** mulberry32 com o estado guardado na própria partida */
export function rand(state: GameState): number {
  let a = (state.rng = (state.rng + 0x6d2b79f5) | 0);
  a = Math.imul(a ^ (a >>> 15), 1 | a);
  a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a;
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}

export function nextId(state: GameState, prefix: string): string {
  state.nextId += 1;
  return `${prefix}${state.nextId}`;
}

export function logEvent(
  game: Game,
  kind: EventKind,
  text: string,
  players: number[],
  territory = -1,
): void {
  const s = game.state;
  s.eventSeq += 1;
  const important = s.human >= 0 && players.includes(s.human);
  s.events.push({ id: s.eventSeq, tS: s.timeS, kind, text, players, territory, important });
  if (s.events.length > RULES.events.keep) s.events.splice(0, s.events.length - RULES.events.keep);
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export function playerName(game: Game, p: number): string {
  return p < 0 ? 'Neutro' : game.state.players[p].name;
}

export function territoryName(game: Game, t: number): string {
  return game.map.territories[t].name;
}

// ------------------------------------------------------------- relações

export type Relation = 'self' | 'ally' | 'leaving' | 'nap' | 'truce' | 'neutral';

export function allianceBetween(s: GameState, a: number, b: number) {
  return s.alliances.find((x) => (x.members[0] === a && x.members[1] === b) || (x.members[0] === b && x.members[1] === a));
}

export function treatyBetween(s: GameState, a: number, b: number) {
  return s.treaties.find((x) => (x.members[0] === a && x.members[1] === b) || (x.members[0] === b && x.members[1] === a));
}

export function relation(s: GameState, a: number, b: number): Relation {
  if (a === b) return 'self';
  if (a < 0 || b < 0) return 'neutral';
  const al = allianceBetween(s, a, b);
  if (al) return al.status === 'active' ? 'ally' : 'leaving';
  const tr = treatyBetween(s, a, b);
  if (tr) return tr.kind;
  return 'neutral';
}

export function isAlly(s: GameState, a: number, b: number): boolean {
  return relation(s, a, b) === 'ally';
}

export function alliesOf(s: GameState, p: number): number[] {
  const out: number[] = [];
  for (const al of s.alliances) {
    if (al.status !== 'active') continue;
    if (al.members[0] === p) out.push(al.members[1]);
    else if (al.members[1] === p) out.push(al.members[0]);
  }
  return out;
}

export function ownedBy(game: Game, p: number): number[] {
  const out: number[] = [];
  const terr = game.state.terr;
  for (const t of game.map.playable) if (terr[t].owner === p) out.push(t);
  return out;
}

export function countOwned(game: Game, p: number): number {
  let n = 0;
  const terr = game.state.terr;
  for (const t of game.map.playable) if (terr[t].owner === p) n++;
  return n;
}

export function fmt(n: number): string {
  return Math.round(n).toLocaleString('pt-BR');
}

/** Número com casas decimais fixas e vírgula, como se escreve em português. */
/** "1 território", "3 territórios". */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function dec(n: number, digits = 2): string {
  return n.toFixed(digits).replace('.', ',');
}
