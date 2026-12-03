// Motor do PaintWar: criação, passo fixo e comandos.
//
// Cada facção pinta células da grade. Uma frente de ataque leva tropas e
// avança pela borda com o alvo (terra livre ou outra facção), gastando
// tropas por célula. Contra outra facção o gasto cresce com a densidade dela
// (tropas em casa ÷ células), então só avança quem leva mais tropas, e a
// tomada é gradual: célula a célula, nunca o território inteiro de uma vez.
import { FACTION_NAMES, FACTION_STYLES } from '../config/factions';
import type { GameMap } from '../map/graph';
import { cellCenter, gridFor, LAND, neighbors, WATER, type PaintGrid } from './grid';
import { BUILDING_INFO, PAINT, TRIBE_NAME_COUNT, TRIBE_TONES, tribeName } from './rules';
import type { PaintAttack, PaintBuildingKind, PaintPlayer, PaintSettings, PaintState } from './types';

export type PaintResult = { ok: true } | { ok: false; reason: string };
const ok = (): PaintResult => ({ ok: true });
const fail = (reason: string): PaintResult => ({ ok: false, reason });

/** Estruturas derivadas do estado, refeitas a partir dele quando preciso. */
export interface PaintRuntime {
  /** células de cada dono que tocam terra de outro dono */
  border: Array<Set<number>>;
  /** marca de visita por célula (evita duplicatas sem alocar) */
  stamp: Uint32Array;
  stampN: number;
  nb: Int32Array;
  /** fila e pais da busca pela água (barcos) */
  queue: Int32Array;
  parent: Int32Array;
  /** células que trocaram de dono desde a última leitura do desenho */
  changed: number[];
  /** a lista estourou sem ser lida: o desenho confere a grade inteira */
  changedOverflow: boolean;
}

export interface PaintGame {
  map: GameMap;
  grid: PaintGrid;
  state: PaintState;
  rt: PaintRuntime;
}

export type PaintCommand =
  | { type: 'spawn'; cell: number }
  | { type: 'attack'; cell: number; ratio: number }
  | { type: 'boat'; cell: number; ratio: number }
  | { type: 'retreat'; id: string }
  | { type: 'build'; kind: PaintBuildingKind; cell: number }
  | { type: 'solvent'; cell: number };

// ------------------------------------------------------------ utilidades

export function prand(s: PaintState): number {
  let a = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  a = Math.imul(a ^ (a >>> 15), 1 | a);
  a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a;
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}

/** Ruído fixo por célula e passo, para a frente não andar em linha reta. */
function hash01(c: number, t: number): number {
  let h = Math.imul(c ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(t + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

function newId(s: PaintState, prefix: string): string {
  s.nextId += 1;
  return `${prefix}${s.nextId}`;
}

export function fmtN(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace('.', ',')} mi`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace('.', ',')} mil`;
  // abaixo de 10 mil: milhar com ponto, sem criar um formatador a cada chamada
  const r = Math.round(a);
  const t = r >= 1000 ? `${Math.floor(r / 1000)}.${String(r % 1000).padStart(3, '0')}` : String(r);
  return n < 0 && r ? `-${t}` : t;
}

export function logPaint(game: PaintGame, text: string, players: number[], cell = -1): void {
  const s = game.state;
  s.eventSeq += 1;
  s.events.push({ id: s.eventSeq, tS: s.timeS, text, players, cell });
  if (s.events.length > PAINT.events.keep) s.events.splice(0, s.events.length - PAINT.events.keep);
}

export function isTribe(s: PaintState, p: number): boolean {
  return p >= 0 && s.players[p].kind === 'tribe';
}

/** Duas facções protegidas uma da outra (início da partida). Tribos nunca. */
export function protectedPair(s: PaintState, a: number, b: number): boolean {
  if (a < 0 || b < 0) return false;
  if (isTribe(s, a) || isTribe(s, b)) return false;
  return s.timeS < s.protectUntilS;
}

export function fill(s: PaintState, p: number): { fill: string; ink: string } {
  const pl = s.players[p];
  if (pl.kind === 'tribe') return TRIBE_TONES[pl.style % TRIBE_TONES.length];
  const st = FACTION_STYLES[pl.style % FACTION_STYLES.length];
  return { fill: st.fill, ink: st.ink };
}

// ------------------------------------------------------------ economia

export function countBuildings(s: PaintState, p: number, kind: PaintBuildingKind): number {
  let n = 0;
  for (const b of s.buildings) if (b.p === p && b.kind === kind) n++;
  return n;
}

export function troopCap(s: PaintState, p: number): number {
  const pl = s.players[p];
  const cap = PAINT.troops.base + pl.cells * PAINT.troops.perCell + countBuildings(s, p, 'cidade') * PAINT.troops.city;
  return pl.kind === 'tribe' ? cap * PAINT.tribe.capMult : cap;
}

export function troopRegen(s: PaintState, p: number): number {
  const pl = s.players[p];
  const cap = troopCap(s, p);
  if (pl.troops >= cap) return -(pl.troops - cap) * PAINT.troops.overflowDecay;
  return (PAINT.troops.regenFixed + cap * PAINT.troops.regenShare) * (1 - pl.troops / cap);
}

export function goldIncome(s: PaintState, p: number): number {
  const pl = s.players[p];
  if (pl.kind === 'tribe') return 0;
  const g = PAINT.gold;
  let ports = 0, others = 0;
  for (const b of s.buildings) if (b.kind === 'porto') { if (b.p === p) ports++; else others++; }
  const trade = ports ? Math.min(g.tradeCap, others * g.trade) * ports : 0;
  return g.base + pl.cells * g.perCell + countBuildings(s, p, 'fabrica') * g.fabrica + ports * g.porto + trade;
}

export function buildCost(s: PaintState, p: number, kind: PaintBuildingKind): number {
  return Math.round(PAINT.build.cost[kind] * Math.pow(PAINT.build.growth, countBuildings(s, p, kind)));
}

export function solventCost(s: PaintState, p: number): number {
  return Math.round(PAINT.solvent.cost * Math.pow(PAINT.solvent.growth, s.players[p].solvent));
}

export function boatLimit(s: PaintState, p: number): number {
  return PAINT.boat.max + countBuildings(s, p, 'porto');
}

/** Tropas em casa por célula: quanto custa tomar cada célula desta facção. */
export function density(s: PaintState, p: number): number {
  const pl = s.players[p];
  return pl.troops / Math.max(1, pl.cells);
}

function fortAt(s: PaintState, g: PaintGrid, p: number, c: number): boolean {
  const r2 = PAINT.build.fortRadius * PAINT.build.fortRadius;
  const x = c % g.w, y = (c - x) / g.w;
  for (const b of s.buildings) {
    if (b.p !== p || b.kind !== 'forte') continue;
    const bx = b.cell % g.w, by = (b.cell - bx) / g.w;
    if ((bx - x) * (bx - x) + (by - y) * (by - y) <= r2) return true;
  }
  return false;
}

/** Tropas que custa pintar a célula c tomando-a de `target`. */
export function cellCost(game: PaintGame, c: number, target: number): number {
  const s = game.state;
  const base = game.grid.cost[c];
  if (target < 0) return base * PAINT.fight.neutral;
  const mult = fortAt(s, game.grid, target, c) ? PAINT.build.fortMult : 1;
  return base * (PAINT.fight.enemyBase + density(s, target) * PAINT.fight.enemyDensity * mult);
}

// ------------------------------------------------------------ posse

function isBorderCell(game: PaintGame, c: number): boolean {
  const { grid, state, rt } = game;
  const o = state.own[c];
  const k = neighbors(grid, c, rt.nb);
  for (let i = 0; i < k; i++) {
    const n = rt.nb[i];
    if (grid.kind[n] === LAND && state.own[n] !== o) return true;
  }
  return false;
}

function touchBorder(game: PaintGame, c: number): void {
  const o = game.state.own[c];
  if (o < 0) return;
  const set = game.rt.border[o];
  if (!set) return;
  if (isBorderCell(game, c)) set.add(c);
  else set.delete(c);
}

const NB_OWNER = new Int32Array(4);

/** Troca o dono de uma célula e mantém contagens, bordas e obras em dia. */
export function setOwner(game: PaintGame, c: number, p: number): void {
  const { state: s, grid, rt } = game;
  const old = s.own[c];
  if (old === p) return;
  s.own[c] = p;
  if (rt.changed.length < 200_000) rt.changed.push(c);
  else rt.changedOverflow = true;
  if (old >= 0) {
    s.players[old].cells -= 1;
    rt.border[old]?.delete(c);
  }
  if (p >= 0) {
    const pl = s.players[p];
    pl.cells += 1;
    if (pl.cells > pl.peakCells) pl.peakCells = pl.cells;
  }
  touchBorder(game, c);
  const k = neighbors(grid, c, NB_OWNER);
  for (let i = 0; i < k; i++) touchBorder(game, NB_OWNER[i]);
  if (s.buildings.length) {
    const bi = s.buildings.findIndex((b) => b.cell === c);
    if (bi >= 0) {
      const b = s.buildings[bi];
      if (p < 0 || b.kind === 'forte') s.buildings.splice(bi, 1);
      else b.p = p;
    }
  }
}

function makeRuntime(grid: PaintGrid, players: number): PaintRuntime {
  const n = grid.kind.length;
  return {
    border: Array.from({ length: players }, () => new Set<number>()),
    stamp: new Uint32Array(n),
    stampN: 0,
    nb: new Int32Array(4),
    queue: new Int32Array(n),
    parent: new Int32Array(n),
    changed: [],
    changedOverflow: true,
  };
}

/** Refaz contagens e bordas a partir do dono de cada célula. */
export function rebuildRuntime(game: PaintGame): void {
  const s = game.state;
  game.rt = makeRuntime(game.grid, s.players.length);
  for (const pl of s.players) pl.cells = 0;
  for (let c = 0; c < s.own.length; c++) {
    const o = s.own[c];
    if (o < 0) continue;
    s.players[o].cells += 1;
    if (isBorderCell(game, c)) game.rt.border[o].add(c);
  }
}

export function makePaintGame(map: GameMap, state: PaintState): PaintGame {
  const grid = gridFor(map);
  const game: PaintGame = { map, grid, state, rt: makeRuntime(grid, state.players.length) };
  rebuildRuntime(game);
  return game;
}

// ------------------------------------------------------------ criação

function seatsOf(st: PaintSettings): Array<{ name: string; style: number }> {
  if (st.seats?.length) return st.seats;
  if (st.humanName) return [{ name: st.humanName, style: st.humanStyle }];
  return [];
}

function blankPlayer(name: string, style: number, kind: PaintPlayer['kind'], difficulty: PaintPlayer['difficulty']): PaintPlayer {
  return {
    name, style, kind, troops: PAINT.startTroops, gold: PAINT.startGold, cells: 0, spawned: false, spawnCell: -1,
    alive: true, eliminatedAtS: 0, solvent: 0, solventReadyS: 0, peakCells: 0, taken: 0, difficulty, botNextS: 0,
  };
}

export function createPaint(map: GameMap, settings: PaintSettings): PaintGame {
  const grid = gridFor(map);
  const state: PaintState = {
    version: 1, mode: 'paintwar', mapId: map.id, tick: 0, timeS: 0, phase: 'spawn',
    settings: { ...settings }, rng: settings.seed | 0 || 1, nextId: 0, players: [], human: -1,
    own: new Int16Array(grid.kind.length).fill(-1),
    attacks: [], boats: [], bombs: [], buildings: [], events: [], eventSeq: 0,
    protectUntilS: PAINT.protectS, winner: null,
  };
  const seats = seatsOf(settings).slice(0, FACTION_STYLES.length);
  const used = new Set<number>();
  for (const seat of seats) {
    let style = Math.max(0, Math.min(FACTION_STYLES.length - 1, seat.style | 0));
    while (used.has(style)) style = (style + 1) % FACTION_STYLES.length;
    used.add(style);
    state.players.push(blankPlayer(seat.name.slice(0, 28) || 'Jogador', style, 'human', null));
  }
  if (seats.length === 1 && !settings.seats?.length) state.human = 0;
  const bots = Math.max(0, Math.min(FACTION_STYLES.length - seats.length, settings.bots | 0));
  for (let i = 0; i < bots; i++) {
    let style = 0;
    while (used.has(style)) style++;
    used.add(style);
    state.players.push(blankPlayer(FACTION_NAMES[style], style, 'bot', settings.difficulty));
  }
  const tribes = Math.max(0, Math.min(40, settings.tribes | 0));
  const names = new Set<number>();
  for (let i = 0; i < tribes; i++) {
    let k = Math.floor(prand(state) * TRIBE_NAME_COUNT);
    while (names.has(k)) k = (k + 1) % TRIBE_NAME_COUNT;
    names.add(k);
    const pl = blankPlayer(tribeName(k), i % TRIBE_TONES.length, 'tribe', null);
    pl.gold = 0;
    state.players.push(pl);
  }
  const game: PaintGame = { map, grid, state, rt: makeRuntime(grid, state.players.length) };
  // tribos e bots nascem já na criação; humanos escolhem o lugar
  state.players.forEach((pl, p) => {
    if (pl.kind === 'human') return;
    const c = pickSpawn(game, pl.kind === 'tribe' ? 0.6 : 1);
    if (c >= 0) spawnAt(game, p, c);
  });
  state.players.forEach((pl, p) => { pl.botNextS = 2 + prand(state) * 3 + (pl.kind === 'tribe' ? 4 : 0) + p * 0.01; });
  logPaint(game, `A tinta está na mesa: ${seats.length ? 'escolha onde nascer' : 'a partida começa'}.`, []);
  return game;
}

/** Sorteia uma célula livre longe das manchas já pintadas. */
export function pickSpawn(game: PaintGame, gapMult = 1, rnd: () => number = () => prand(game.state)): number {
  const { grid, state: s } = game;
  const n = grid.kind.length;
  const spawns = s.players.filter((pl) => pl.spawned).map((pl) => pl.spawnCell);
  const gap = PAINT.spawnGap * gapMult;
  let best = -1, bestD = -1;
  for (let tries = 0; tries < 80; tries++) {
    const c = Math.floor(rnd() * n);
    if (grid.kind[c] !== LAND || s.own[c] >= 0) continue;
    const x = c % grid.w, y = (c - x) / grid.w;
    let d = Infinity;
    for (const o of spawns) {
      const ox = o % grid.w, oy = (o - ox) / grid.w;
      d = Math.min(d, Math.hypot(ox - x, oy - y));
    }
    if (d >= gap * 2.5) return c;
    if (d > bestD) { bestD = d; best = c; }
  }
  return best;
}

export function spawnBlocked(game: PaintGame, p: number, c: number): string {
  const { grid, state: s } = game;
  if (c < 0 || c >= grid.kind.length || grid.kind[c] !== LAND) return 'Escolha um ponto em terra.';
  if (s.own[c] >= 0 && s.own[c] !== p) return 'Esse lugar já tem dono.';
  const x = c % grid.w, y = (c - x) / grid.w;
  for (let q = 0; q < s.players.length; q++) {
    const pl = s.players[q];
    if (q === p || !pl.spawned || pl.kind === 'tribe') continue;
    const ox = pl.spawnCell % grid.w, oy = (pl.spawnCell - ox) / grid.w;
    if (Math.hypot(ox - x, oy - y) < PAINT.spawnGap) return `Muito perto de ${pl.name}.`;
  }
  return '';
}

/** Pinta a mancha inicial em volta de c (só células livres). */
export function spawnAt(game: PaintGame, p: number, c: number): void {
  const { grid, state: s } = game;
  const pl = s.players[p];
  if (pl.spawned) {
    // trocar de lugar durante a escolha: apaga a mancha anterior
    for (let i = 0; i < s.own.length; i++) if (s.own[i] === p) setOwner(game, i, -1);
  }
  const r = pl.kind === 'tribe' ? PAINT.tribe.minRadius + Math.floor(prand(s) * (PAINT.tribe.maxRadius - PAINT.tribe.minRadius + 1)) : PAINT.spawnRadius;
  const x0 = c % grid.w, y0 = (c - x0) / grid.w;
  for (let y = Math.max(0, y0 - r); y <= Math.min(grid.h - 1, y0 + r); y++) {
    for (let x = Math.max(0, x0 - r); x <= Math.min(grid.w - 1, x0 + r); x++) {
      if ((x - x0) * (x - x0) + (y - y0) * (y - y0) > r * r + r) continue;
      const i = y * grid.w + x;
      if (grid.kind[i] === LAND && s.own[i] < 0) setOwner(game, i, p);
    }
  }
  if (s.own[c] < 0) setOwner(game, c, p);
  pl.spawned = true;
  pl.spawnCell = c;
  pl.alive = true;
  if (pl.kind === 'tribe') pl.troops = Math.round(pl.cells * 9 + 300);
}

/** Começa a partida: quem não escolheu nasce num lugar sorteado. */
export function startPaint(game: PaintGame, rnd?: () => number): void {
  const s = game.state;
  if (s.phase !== 'spawn') return;
  s.players.forEach((pl, p) => {
    if (pl.spawned) return;
    const c = pickSpawn(game, 1, rnd);
    if (c >= 0) spawnAt(game, p, c);
    else { pl.alive = false; pl.eliminatedAtS = 0; }
  });
  s.phase = 'running';
  s.timeS = 0;
  s.protectUntilS = PAINT.protectS;
  logPaint(game, `Começou! Por ${PAINT.protectS} s ninguém ataca outra facção: pinte a terra livre e as tribos.`, []);
}

// ------------------------------------------------------------ passo

export function stepPaint(game: PaintGame): void {
  const s = game.state;
  if (s.phase !== 'running') return;
  const dt = PAINT.dt;
  const prevSec = Math.floor(s.timeS);
  s.tick += 1;
  s.timeS = Math.round((s.timeS + dt) * 1000) / 1000;
  const newSec = Math.floor(s.timeS) !== prevSec;
  const wasProtected = s.timeS - dt < s.protectUntilS;

  // tropas e ouro
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    if (!pl.alive || !pl.spawned) continue;
    pl.troops = Math.max(0, pl.troops + troopRegen(s, p) * dt);
    pl.gold += goldIncome(s, p) * dt;
  }

  // frentes de ataque, na ordem em que foram abertas
  for (let i = 0; i < s.attacks.length; i++) {
    if (!stepAttack(game, s.attacks[i])) { s.attacks.splice(i, 1); i--; }
  }
  // barcos e solvente que chegam
  for (let i = 0; i < s.boats.length; i++) {
    const b = s.boats[i];
    if (s.timeS >= b.arriveS) { s.boats.splice(i, 1); i--; landBoat(game, b.p, b.to, b.troops); }
  }
  for (let i = 0; i < s.bombs.length; i++) {
    const b = s.bombs[i];
    if (s.timeS >= b.arriveS) { s.bombs.splice(i, 1); i--; splash(game, b.p, b.to); }
  }
  if (wasProtected && s.timeS >= s.protectUntilS) logPaint(game, 'Fim da proteção: agora as facções podem se atacar.', []);
  if (newSec) checkEnd(game);
}

function refund(s: PaintState, a: PaintAttack, share = 1): void {
  const pl = s.players[a.p];
  if (pl.alive) pl.troops += a.troops * share;
  a.troops = 0;
}

/** Um passo de uma frente. Devolve false quando a frente acabou. */
function stepAttack(game: PaintGame, a: PaintAttack): boolean {
  const { state: s, grid, rt } = game;
  const pl = s.players[a.p];
  if (!pl.alive) return false;
  if (a.target >= 0 && (!s.players[a.target].alive || protectedPair(s, a.p, a.target))) { refund(s, a); return false; }
  if (a.troops < 0.5) return false;

  // células do alvo que tocam a borda do atacante
  rt.stampN = (rt.stampN + 1) >>> 0 || 1;
  const S = rt.stampN;
  const cand: number[] = [];
  const nb = rt.nb;
  for (const b of rt.border[a.p]) {
    const k = neighbors(grid, b, nb);
    for (let i = 0; i < k; i++) {
      const n = nb[i];
      if (rt.stamp[n] === S || grid.kind[n] !== LAND || s.own[n] !== a.target) continue;
      rt.stamp[n] = S;
      cand.push(n);
    }
  }
  if (!cand.length) {
    refund(s, a);
    return false;
  }

  let rate: number = PAINT.fight.rateNeutral;
  if (a.target >= 0) {
    const need = density(s, a.target) * PAINT.fight.enemyDensity * cand.length + 1;
    rate = PAINT.fight.rateEnemy * Math.min(2.2, Math.max(0.35, a.troops / need));
  }
  a.acc += Math.max(0.6, cand.length * rate);
  const k = Math.min(cand.length, Math.floor(a.acc));
  a.acc -= k;
  if (!k) return true;

  if (k < cand.length) {
    // prioridade: células mais cercadas pelo atacante, perto do ponto
    // clicado, com um pouco de ruído para a borda sair irregular, como tinta
    const fx = a.focus % grid.w, fy = (a.focus - fx) / grid.w;
    const own = s.own;
    const score = new Float64Array(cand.length);
    const w = grid.w, h = grid.h;
    for (let i = 0; i < cand.length; i++) {
      const c = cand[i];
      const x = c % w, y = (c - x) / w;
      // vizinhos próprios (diagonais valem menos): a mancha cresce redonda
      let mine = 0;
      if (x > 0 && own[c - 1] === a.p) mine++;
      if (x < w - 1 && own[c + 1] === a.p) mine++;
      if (y > 0 && own[c - w] === a.p) mine++;
      if (y < h - 1 && own[c + w] === a.p) mine++;
      if (x > 0 && y > 0 && own[c - w - 1] === a.p) mine += 0.5;
      if (x < w - 1 && y > 0 && own[c - w + 1] === a.p) mine += 0.5;
      if (x > 0 && y < h - 1 && own[c + w - 1] === a.p) mine += 0.5;
      if (x < w - 1 && y < h - 1 && own[c + w + 1] === a.p) mine += 0.5;
      // ruído fixo da célula (bordas irregulares, como tinta que escorre) e
      // um pouco de ruído do passo
      score[i] = mine * 0.9 + hash01(c, 7) * 1.7 + hash01(c, s.tick) * 0.4 - Math.hypot(x - fx, y - fy) / PAINT.fight.focusScale - (grid.cost[c] - 1) * 1.5;
    }
    const order = cand.map((_, i) => i).sort((i, j) => score[j] - score[i]);
    for (let i = 0; i < k; i++) cand[i] = cand[order[i]];
  }

  for (let i = 0; i < k; i++) {
    const c = cand[i];
    if (s.own[c] !== a.target) continue;
    const cost = cellCost(game, c, a.target);
    if (a.troops < cost) { a.troops = 0; break; }
    a.troops -= cost;
    if (a.target >= 0) {
      const def = s.players[a.target];
      def.troops = Math.max(0, def.troops - density(s, a.target) * PAINT.fight.defenderLoss);
      pl.taken += 1;
    }
    setOwner(game, c, a.p);
    const [cx, cy] = cellCenter(grid, c);
    a.ax = a.ax ? a.ax * 0.92 + cx * 0.08 : cx;
    a.ay = a.ay ? a.ay * 0.92 + cy * 0.08 : cy;
  }
  if (a.target >= 0 && s.players[a.target].cells === 0) eliminate(game, a.target, a.p);
  return a.troops >= 0.5;
}

function eliminate(game: PaintGame, p: number, by: number): void {
  const s = game.state;
  const pl = s.players[p];
  if (!pl.alive) return;
  pl.alive = false;
  pl.eliminatedAtS = s.timeS;
  pl.troops = 0;
  s.attacks = s.attacks.filter((a) => a.p !== p);
  s.boats = s.boats.filter((b) => b.p !== p);
  s.bombs = s.bombs.filter((b) => b.p !== p);
  const who = by >= 0 ? s.players[by].name : 'o solvente';
  if (pl.kind === 'tribe') logPaint(game, by >= 0 ? `${who} absorveu ${pl.name}.` : `O solvente dissolveu ${pl.name}.`, [p, by].filter((x) => x >= 0));
  else logPaint(game, `${pl.name} saiu do mapa, pintada por ${who}.`, [p, by].filter((x) => x >= 0));
}

function landBoat(game: PaintGame, p: number, cell: number, troops: number): void {
  const s = game.state;
  const pl = s.players[p];
  if (!pl.alive) return;
  const o = s.own[cell];
  if (o === p) { pl.troops += troops; return; }
  if (protectedPair(s, p, o)) { pl.troops += troops; logPaint(game, `O desembarque de ${pl.name} voltou: ainda há proteção.`, [p]); return; }
  const cost = cellCost(game, cell, o);
  if (troops < cost) {
    logPaint(game, `O desembarque de ${pl.name} foi repelido na praia.`, [p, o].filter((x) => x >= 0), cell);
    return;
  }
  if (o >= 0) {
    const def = s.players[o];
    def.troops = Math.max(0, def.troops - density(s, o) * PAINT.fight.defenderLoss);
  }
  setOwner(game, cell, p);
  if (o >= 0 && s.players[o].cells === 0) eliminate(game, o, p);
  const rest = troops - cost;
  logPaint(game, `${pl.name} desembarcou ${o >= 0 ? `nas terras de ${s.players[o].name}` : 'em terra livre'}.`, [p, o].filter((x) => x >= 0), cell);
  if (rest >= 1) openAttack(game, p, o >= 0 && !s.players[o].alive ? -1 : o, rest, cell);
}

function splash(game: PaintGame, p: number, cell: number): void {
  const { state: s, grid } = game;
  const r = PAINT.solvent.radius;
  const x0 = cell % grid.w, y0 = (cell - x0) / grid.w;
  const hit = new Map<number, number>();
  for (let y = Math.max(0, y0 - r); y <= Math.min(grid.h - 1, y0 + r); y++) {
    for (let x = Math.max(0, x0 - r); x <= Math.min(grid.w - 1, x0 + r); x++) {
      if ((x - x0) * (x - x0) + (y - y0) * (y - y0) > r * r) continue;
      const c = y * grid.w + x;
      const o = s.own[c];
      if (o < 0 || o === p) continue;
      hit.set(o, (hit.get(o) ?? 0) + 1);
      s.players[o].troops = Math.max(0, s.players[o].troops - density(s, o));
      setOwner(game, c, -1);
    }
  }
  s.buildings = s.buildings.filter((b) => {
    if (b.p === p) return true;
    const bx = b.cell % grid.w, by = (b.cell - bx) / grid.w;
    return (bx - x0) * (bx - x0) + (by - y0) * (by - y0) > r * r;
  });
  const names = [...hit.keys()].map((o) => s.players[o].name);
  logPaint(game, `O solvente de ${s.players[p].name} dissolveu ${[...hit.values()].reduce((a, b) => a + b, 0)} células${names.length ? ` de ${names.join(', ')}` : ''}.`, [p, ...hit.keys()], cell);
  for (const o of hit.keys()) if (s.players[o].cells === 0) eliminate(game, o, p);
}

function checkEnd(game: PaintGame): void {
  const s = game.state;
  if (s.phase !== 'running') return;
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    if (pl.alive && pl.spawned && pl.cells === 0) eliminate(game, p, -1);
  }
  const land = game.grid.landCells;
  const rivals = s.players.map((pl, p) => ({ pl, p })).filter((x) => x.pl.kind !== 'tribe');
  const alive = rivals.filter((x) => x.pl.alive);
  const humans = rivals.filter((x) => x.pl.kind === 'human');
  const end = (players: number[], reason: string) => {
    s.winner = { players, atS: s.timeS, reason };
    s.phase = 'ended';
    s.attacks = [];
    s.boats = [];
    s.bombs = [];
    logPaint(game, reason, players);
  };
  const lead = alive.slice().sort((a, b) => b.pl.cells - a.pl.cells)[0];
  if (lead && lead.pl.cells / land >= s.settings.goal) {
    end([lead.p], `${lead.pl.name} pintou ${Math.round((lead.pl.cells / land) * 100)}% do mapa e venceu.`);
  } else if (rivals.length > 1 && alive.length === 1) {
    end([alive[0].p], `${alive[0].pl.name} é a última facção de pé e venceu.`);
  } else if (humans.length && humans.every((x) => !x.pl.alive)) {
    end(lead ? [lead.p] : [], humans.length === 1 ? `${humans[0].pl.name} foi pintada para fora do mapa.` : 'Todas as pessoas saíram do mapa.');
  } else if (s.settings.timeLimitMin > 0 && s.timeS >= s.settings.timeLimitMin * 60 && lead) {
    end([lead.p], `Tempo esgotado: ${lead.pl.name} tem a maior parte do mapa e venceu.`);
  }
}

// ------------------------------------------------------------ consultas

/** A facção p encosta por terra em células de `target`? */
export function touches(game: PaintGame, p: number, target: number): boolean {
  const { grid, state: s, rt } = game;
  const nb = new Int32Array(4);
  for (const b of rt.border[p] ?? []) {
    const k = neighbors(grid, b, nb);
    for (let i = 0; i < k; i++) if (grid.kind[nb[i]] === LAND && s.own[nb[i]] === target) return true;
  }
  return false;
}

/** Facções vizinhas por terra e quantas células de contato. */
export function neighborCounts(game: PaintGame, p: number): Map<number, number> {
  const { grid, state: s, rt } = game;
  const out = new Map<number, number>();
  const nb = new Int32Array(4);
  for (const b of rt.border[p] ?? []) {
    const k = neighbors(grid, b, nb);
    for (let i = 0; i < k; i++) {
      const n = nb[i];
      if (grid.kind[n] !== LAND) continue;
      const o = s.own[n];
      if (o !== p) out.set(o, (out.get(o) ?? 0) + 1);
    }
  }
  return out;
}

/**
 * Caminho pela água até a costa de `to`, partindo da costa de p mais
 * próxima. Devolve [célula de terra de partida, ...trajeto na água] ou null.
 */
export function seaRoute(game: PaintGame, p: number, to: number): number[] | null {
  const { grid, state: s, rt } = game;
  if (!grid.coast[to]) return null;
  const q = rt.queue, parent = rt.parent;
  rt.stampN = (rt.stampN + 1) >>> 0 || 1;
  const S = rt.stampN;
  let head = 0, tail = 0;
  const nb = new Int32Array(4);
  let k = neighbors(grid, to, nb);
  for (let i = 0; i < k; i++) {
    const n = nb[i];
    if (grid.kind[n] === WATER && rt.stamp[n] !== S) { rt.stamp[n] = S; parent[n] = -1; q[tail++] = n; }
  }
  let layerEnd = tail, d = 0;
  while (head < tail) {
    if (head === layerEnd) { d++; layerEnd = tail; if (d > PAINT.boat.maxPath) return null; }
    const c = q[head++];
    k = neighbors(grid, c, nb);
    for (let i = 0; i < k; i++) {
      const n = nb[i];
      if (grid.kind[n] === LAND && s.own[n] === p) {
        // achou a costa de p: monta o trajeto do ponto de partida até o alvo
        const path = [n];
        let x = c;
        while (x >= 0) { path.push(x); x = parent[x]; }
        return path;
      }
      if (grid.kind[n] !== WATER || rt.stamp[n] === S) continue;
      rt.stamp[n] = S;
      parent[n] = c;
      q[tail++] = n;
    }
  }
  return null;
}

/** Simplifica um trajeto de células para no máximo ~40 pontos. */
function thin(path: number[]): number[] {
  if (path.length <= 40) return path;
  const step = (path.length - 1) / 39;
  const out: number[] = [];
  for (let i = 0; i < 40; i++) out.push(path[Math.round(i * step)]);
  return out;
}

export type ClickIntent =
  | { kind: 'none'; reason: string }
  | { kind: 'spawn' }
  | { kind: 'expand'; troops: number }
  | { kind: 'attack'; target: number; troops: number }
  | { kind: 'boat'; target: number; troops: number };

/** O que um clique em c faria agora (para a dica e para o comando). */
export function clickIntent(game: PaintGame, p: number, c: number, ratio: number): ClickIntent {
  const { grid, state: s } = game;
  if (p < 0) return { kind: 'none', reason: '' };
  if (s.phase === 'spawn') {
    const why = spawnBlocked(game, p, c);
    return why ? { kind: 'none', reason: why } : { kind: 'spawn' };
  }
  if (s.phase !== 'running') return { kind: 'none', reason: '' };
  const pl = s.players[p];
  if (!pl.alive) return { kind: 'none', reason: 'Sua facção saiu do mapa.' };
  if (c < 0 || grid.kind[c] !== LAND) return { kind: 'none', reason: grid.kind[c] === WATER ? '' : 'Terra fora do jogo.' };
  const o = s.own[c];
  if (o === p) return { kind: 'none', reason: '' };
  const troops = Math.floor(pl.troops * ratio);
  if (troops < 1) return { kind: 'none', reason: 'Sem tropas para enviar.' };
  if (protectedPair(s, p, o)) return { kind: 'none', reason: `Proteção: ${s.players[o].name} não pode ser atacada por mais ${Math.ceil(s.protectUntilS - s.timeS)} s.` };
  // terra livre: a frente sai de qualquer borda com terra livre e puxa para o clique
  if (touches(game, p, o)) return o < 0 ? { kind: 'expand', troops } : { kind: 'attack', target: o, troops };
  if (grid.coast[c]) return { kind: 'boat', target: o, troops };
  return { kind: 'none', reason: o < 0 ? 'Longe da sua tinta: avance por terra ou desembarque numa costa.' : `Sem fronteira com ${s.players[o].name}: avance até ela ou desembarque numa costa.` };
}

// ------------------------------------------------------------ comandos

function openAttack(game: PaintGame, p: number, target: number, troops: number, focus: number): void {
  const s = game.state;
  // tropas contra tropas: frentes opostas se anulam primeiro
  if (target >= 0) {
    const opp = s.attacks.find((a) => a.p === target && a.target === p);
    if (opp) {
      const m = Math.min(opp.troops, troops);
      opp.troops -= m;
      troops -= m;
      if (opp.troops < 0.5) s.attacks.splice(s.attacks.indexOf(opp), 1);
      if (troops < 0.5) return;
    }
  }
  const same = s.attacks.find((a) => a.p === p && a.target === target);
  if (same) {
    same.troops += troops;
    same.focus = focus;
    return;
  }
  s.attacks.push({ id: newId(s, 'f'), p, target, troops, focus, ax: 0, ay: 0, acc: 0, startS: s.timeS });
}

function clampRatio(r: number): number {
  return Number.isFinite(r) ? Math.min(1, Math.max(0.01, r)) : 0.25;
}

function validCell(game: PaintGame, c: unknown): c is number {
  return Number.isInteger(c) && (c as number) >= 0 && (c as number) < game.grid.kind.length;
}

/** Valida sem mudar nada (clientes usam antes de enviar). */
export function checkPaint(game: PaintGame, p: number, cmd: PaintCommand): PaintResult {
  const s = game.state;
  if (!cmd || typeof cmd !== 'object') return fail('Comando inválido.');
  if (p < 0 || p >= s.players.length) return fail('Jogador inválido.');
  const pl = s.players[p];
  if (s.phase === 'ended') return fail('A partida terminou.');
  switch (cmd.type) {
    case 'spawn': {
      if (s.phase !== 'spawn') return fail('A escolha do lugar já terminou.');
      if (!validCell(game, cmd.cell)) return fail('Célula inválida.');
      const why = spawnBlocked(game, p, cmd.cell);
      return why ? fail(why) : ok();
    }
    case 'attack':
    case 'boat': {
      if (s.phase !== 'running') return fail('Espere a partida começar.');
      if (!validCell(game, cmd.cell)) return fail('Célula inválida.');
      const it = clickIntent(game, p, cmd.cell, clampRatio(cmd.ratio));
      if (it.kind === 'none') return fail(it.reason || 'Nada a fazer aí.');
      if (cmd.type === 'boat' || it.kind === 'boat') {
        if (!game.grid.coast[cmd.cell]) return fail('O barco só desembarca na costa.');
        if (s.boats.filter((b) => b.p === p).length >= boatLimit(s, p)) return fail(`Limite de ${boatLimit(s, p)} barcos no mar. Portos aumentam o limite.`);
        if (Math.floor(pl.troops * clampRatio(cmd.ratio)) < PAINT.boat.minTroops) return fail(`Um barco leva no mínimo ${PAINT.boat.minTroops} tropas.`);
      }
      return ok();
    }
    case 'retreat': {
      const a = s.attacks.find((x) => x.id === cmd.id);
      if (!a || a.p !== p) return fail('Frente não encontrada.');
      return ok();
    }
    case 'build': {
      if (s.phase !== 'running') return fail('Espere a partida começar.');
      if (!BUILDING_INFO[cmd.kind]) return fail('Obra desconhecida.');
      if (pl.kind === 'tribe') return fail('Tribos não constroem.');
      if (!validCell(game, cmd.cell) || s.own[cmd.cell] !== p) return fail('Construa dentro da sua tinta.');
      if (cmd.kind === 'porto' && !game.grid.coast[cmd.cell]) return fail('O porto precisa ficar na costa.');
      const g = game.grid;
      const x = cmd.cell % g.w, y = (cmd.cell - x) / g.w;
      for (const b of s.buildings) {
        const bx = b.cell % g.w, by = (b.cell - bx) / g.w;
        if (Math.hypot(bx - x, by - y) < PAINT.build.gap) return fail('Muito perto de outra obra.');
      }
      const cost = buildCost(s, p, cmd.kind);
      if (pl.gold < cost) return fail(`Faltam ${fmtN(cost - pl.gold)} de ouro.`);
      return ok();
    }
    case 'solvent': {
      if (s.phase !== 'running') return fail('Espere a partida começar.');
      if (!validCell(game, cmd.cell) || game.grid.kind[cmd.cell] !== LAND) return fail('Mire em terra.');
      if (s.timeS < s.protectUntilS) return fail('O solvente só pode ser usado depois da proteção.');
      if (s.timeS < pl.solventReadyS) return fail(`O solvente fica pronto em ${Math.ceil(pl.solventReadyS - s.timeS)} s.`);
      const cost = solventCost(s, p);
      if (pl.gold < cost) return fail(`Faltam ${fmtN(cost - pl.gold)} de ouro.`);
      if (pl.spawnCell < 0) return fail('Sem ponto de lançamento.');
      return ok();
    }
    default:
      return fail('Comando desconhecido.');
  }
}

export function applyPaint(game: PaintGame, p: number, cmd: PaintCommand): PaintResult {
  const r = checkPaint(game, p, cmd);
  if (!r.ok) return r;
  const s = game.state;
  const pl = s.players[p];
  switch (cmd.type) {
    case 'spawn':
      spawnAt(game, p, cmd.cell);
      // sozinho, a partida começa assim que você escolhe
      if (s.players.filter((x) => x.kind === 'human').every((x) => x.spawned) && s.human >= 0) startPaint(game);
      return ok();
    case 'attack':
    case 'boat': {
      const ratio = clampRatio(cmd.ratio);
      const it = clickIntent(game, p, cmd.cell, ratio);
      if (it.kind === 'none' || it.kind === 'spawn') return fail('Nada a fazer aí.');
      const troops = it.troops;
      if (cmd.type === 'boat' || it.kind === 'boat') {
        const route = seaRoute(game, p, cmd.cell);
        if (!route) return fail('Nenhuma costa sua alcança essa praia pelo mar.');
        const path = thin(route.slice(1));
        const len = route.length - 1;
        pl.troops -= troops;
        s.boats.push({ id: newId(s, 'b'), p, troops, to: cmd.cell, path, departS: s.timeS, arriveS: s.timeS + Math.max(1.5, len / PAINT.boat.speed) });
        return ok();
      }
      pl.troops -= troops;
      openAttack(game, p, it.kind === 'attack' ? it.target : -1, troops, cmd.cell);
      return ok();
    }
    case 'retreat': {
      const i = s.attacks.findIndex((x) => x.id === cmd.id);
      refund(s, s.attacks[i], PAINT.fight.retreatKeep);
      s.attacks.splice(i, 1);
      return ok();
    }
    case 'build': {
      pl.gold -= buildCost(s, p, cmd.kind);
      s.buildings.push({ id: newId(s, 'o'), kind: cmd.kind, p, cell: cmd.cell });
      if (pl.kind === 'human') logPaint(game, `${pl.name} ergueu ${cmd.kind === 'cidade' ? 'uma cidade' : cmd.kind === 'fabrica' ? 'uma fábrica' : cmd.kind === 'forte' ? 'um forte' : 'um porto'}.`, [p], cmd.cell);
      return ok();
    }
    case 'solvent': {
      pl.gold -= solventCost(s, p);
      pl.solvent += 1;
      pl.solventReadyS = s.timeS + PAINT.solvent.cooldownS;
      const g = game.grid;
      const [ax, ay] = cellCenter(g, pl.spawnCell), [bx, by] = cellCenter(g, cmd.cell);
      const dist = Math.hypot(ax - bx, ay - by) / g.cell;
      s.bombs.push({ id: newId(s, 'x'), p, from: pl.spawnCell, to: cmd.cell, departS: s.timeS, arriveS: s.timeS + Math.max(2, dist / PAINT.solvent.speed) });
      const o = s.own[cmd.cell];
      logPaint(game, `${pl.name} lançou solvente${o >= 0 && o !== p ? ` contra ${s.players[o].name}` : ''}.`, [p, o].filter((x) => x >= 0 && x !== p).concat(p), cmd.cell);
      return ok();
    }
  }
  return fail('Comando desconhecido.');
}

/** Avança vários segundos (testes e simulação). */
export function advancePaint(game: PaintGame, seconds: number, each?: () => void): void {
  const n = Math.round(seconds / PAINT.dt);
  for (let i = 0; i < n && game.state.phase === 'running'; i++) {
    stepPaint(game);
    each?.();
  }
}

/** Parte da terra que a facção pinta (0–1). */
export function landShare(game: PaintGame, p: number): number {
  return game.state.players[p].cells / Math.max(1, game.grid.landCells);
}
