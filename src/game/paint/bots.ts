// Bots e tribos do PaintWar. Decidem de tempos em tempos usando só os
// comandos de qualquer jogador (mesmas regras, nenhum recurso extra).
//
// Tribos: crescem devagar pela terra livre e só se defendem.
// Facções do computador: pintam a terra livre, erguem obras, atacam o
// vizinho mais fraco quando têm tropas de sobra e atravessam o mar quando
// a terra acaba.
import { LAND, neighbors } from './grid';
import {
  applyPaint, buildCost, countBuildings, density, prand, protectedPair, solventCost, stepPaint, troopCap,
  type PaintGame,
} from './engine';
import { PAINT } from './rules';
import type { PaintBuildingKind } from './types';

const INTERVAL = { facil: 3.2, normal: 2.1, dificil: 1.3 } as const;
/** quanto a mais de tropas o bot quer levar, em relação ao defensor */
const NEED = { facil: 1.7, normal: 1.3, dificil: 1.05 } as const;

interface Contact { n: number; cell: number }

function contacts(game: PaintGame, p: number): Map<number, Contact> {
  const { grid, state: s, rt } = game;
  const out = new Map<number, Contact>();
  const nb = new Int32Array(4);
  for (const b of rt.border[p] ?? []) {
    const k = neighbors(grid, b, nb);
    for (let i = 0; i < k; i++) {
      const n = nb[i];
      if (grid.kind[n] !== LAND) continue;
      const o = s.own[n];
      if (o === p) continue;
      const c = out.get(o);
      if (c) {
        c.n++;
        // uma célula de contato qualquer, sorteada de modo estável
        if (((n * 2654435761) >>> 0) % c.n === 0) c.cell = n;
      } else out.set(o, { n: 1, cell: n });
    }
  }
  return out;
}

/** Sorteia uma célula própria que aceite uma obra. */
function siteFor(game: PaintGame, p: number, kind: PaintBuildingKind, near = -1): number {
  const { grid, state: s } = game;
  const border = game.rt.border[p];
  for (let tries = 0; tries < 160; tries++) {
    let c: number;
    if (kind === 'forte' && near >= 0) {
      // perto do ponto de contato, um pouco para dentro
      const x0 = near % grid.w, y0 = (near - x0) / grid.w;
      const x = x0 + Math.round((prand(s) - 0.5) * 20), y = y0 + Math.round((prand(s) - 0.5) * 20);
      if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) continue;
      c = y * grid.w + x;
    } else if (kind === 'porto') {
      c = Math.floor(prand(s) * grid.kind.length);
      if (!grid.coast[c]) continue;
    } else {
      c = Math.floor(prand(s) * grid.kind.length);
      if (border.has(c)) continue;
    }
    if (s.own[c] !== p) continue;
    if (applyPaint(game, p, { type: 'build', kind, cell: c }).ok) return c;
  }
  return -1;
}

function think(game: PaintGame, p: number): void {
  const s = game.state;
  const pl = s.players[p];
  const cap = troopCap(s, p);
  const fill = pl.troops / cap;
  const near = contacts(game, p);
  const free = near.get(-1);
  const attacking = (t: number) => s.attacks.find((a) => a.p === p && a.target === t);

  if (pl.kind === 'tribe') {
    if (free && fill > 0.55 && !attacking(-1) && prand(s) < 0.6) applyPaint(game, p, { type: 'attack', cell: free.cell, ratio: 0.2 });
    return;
  }
  const diff = pl.difficulty ?? 'normal';

  // obras
  const want: PaintBuildingKind[] = [];
  const fabricas = countBuildings(s, p, 'fabrica'), cidades = countBuildings(s, p, 'cidade');
  if (fabricas < 1 + pl.cells / 10000) want.push('fabrica');
  if (fill > 0.8 || cidades < pl.cells / 12000) want.push('cidade');
  if (countBuildings(s, p, 'porto') < 1 && pl.cells > 2400 && prand(s) < 0.5) want.push('porto');
  let strongest = -1, sd = 0;
  for (const [o] of near) {
    if (o < 0 || s.players[o].kind === 'tribe') continue;
    const d = density(s, o);
    if (d > sd) { sd = d; strongest = o; }
  }
  if (strongest >= 0 && sd > density(s, p) * 1.2 && countBuildings(s, p, 'forte') < 1 + pl.cells / 12000) want.unshift('forte');
  for (const kind of want) {
    if (pl.gold < buildCost(s, p, kind)) continue;
    siteFor(game, p, kind, kind === 'forte' ? near.get(strongest)?.cell ?? -1 : -1);
    break;
  }

  // terra livre primeiro
  if (free && fill > 0.3) {
    const cur = attacking(-1);
    if (!cur || cur.troops < pl.troops * 0.2) applyPaint(game, p, { type: 'attack', cell: free.cell, ratio: diff === 'dificil' ? 0.45 : 0.35 });
  }

  // vizinho mais fraco (tribos contam, protegidos não)
  if (!free || fill > 0.7) {
    let best = -1, bestScore = Infinity;
    for (const [o, c] of near) {
      if (o < 0 || protectedPair(s, p, o)) continue;
      const def = s.players[o];
      const score = def.troops / Math.max(1, c.n) + (def.kind === 'tribe' ? -50 : 0);
      if (score < bestScore) { bestScore = score; best = o; }
    }
    if (best >= 0 && !attacking(best)) {
      const def = s.players[best];
      const send = pl.troops * 0.5;
      // basta vencer a frente de contato (a tomada é gradual), mas sem se suicidar
      const contact = Math.min(def.cells, near.get(best)!.n * 6);
      const needed = (PAINT.fight.enemyBase + density(s, best) * PAINT.fight.enemyDensity) * contact;
      if (send > needed * NEED[diff] && fill > 0.45) applyPaint(game, p, { type: 'attack', cell: near.get(best)!.cell, ratio: 0.5 });
    }
  }

  // solvente contra o vizinho mais denso
  if (diff !== 'facil' && strongest >= 0 && s.timeS >= s.protectUntilS && pl.gold > solventCost(s, p) * 1.2 && prand(s) < 0.3) {
    applyPaint(game, p, { type: 'solvent', cell: near.get(strongest)!.cell });
  }

  // sem terra livre nem vizinho atacável: atravessa o mar
  if (!free && fill > 0.6 && !s.boats.some((b) => b.p === p) && prand(s) < 0.5) {
    const g = game.grid;
    const [sx, sy] = [pl.spawnCell % g.w, Math.floor(pl.spawnCell / g.w)];
    let target = -1, td = Infinity;
    for (let tries = 0; tries < 200; tries++) {
      const c = Math.floor(prand(s) * g.kind.length);
      if (!g.coast[c]) continue;
      const o = s.own[c];
      if (o === p || protectedPair(s, p, o)) continue;
      if (o >= 0 && density(s, o) * 3 > pl.troops * 0.4) continue;
      const x = c % g.w, y = (c - x) / g.w;
      const d = Math.hypot(x - sx, y - sy) + (o < 0 ? 0 : 80);
      if (d < td) { td = d; target = c; }
    }
    if (target >= 0) applyPaint(game, p, { type: 'boat', cell: target, ratio: 0.4 });
  }
}

export function stepPaintBots(game: PaintGame): void {
  const s = game.state;
  if (s.phase !== 'running') return;
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    if (pl.kind === 'human' || !pl.alive || !pl.spawned || s.timeS < pl.botNextS) continue;
    const base = pl.kind === 'tribe' ? 5 : INTERVAL[pl.difficulty ?? 'normal'];
    pl.botNextS = s.timeS + base * (0.75 + prand(s) * 0.5);
    think(game, p);
  }
}

/** Um passo completo: regras e depois os bots. */
export function tickPaint(game: PaintGame): void {
  stepPaint(game);
  stepPaintBots(game);
}

/** Avança vários segundos com bots (testes e simulação). */
export function runPaint(game: PaintGame, seconds: number): void {
  const n = Math.round(seconds / PAINT.dt);
  for (let i = 0; i < n && game.state.phase === 'running'; i++) tickPaint(game);
}
