// Modo PaintWar: grade, regras de avanço célula a célula, obras, mar,
// solvente, bots, e a partida em rede (diferenças e sala online).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PaintHost } from '../src/app/painthost';
import { runPaint } from '../src/game/paint/bots';
import {
  advancePaint, applyPaint, cellCost, checkPaint, createPaint, density, makePaintGame, rebuildRuntime, seaRoute, setOwner, spawnAt,
  startPaint, troopCap, type PaintGame,
} from '../src/game/paint/engine';
import { buildGrid, gridFor, LAND, targetCells } from '../src/game/paint/grid';
import { PAINT } from '../src/game/paint/rules';
import type { PaintSettings } from '../src/game/paint/types';
import { PaintDiffEncoder, applyPaintDiff, decodeOwners, encodeOwners, snapshotOf, stateFromSnap } from '../src/net/paintnet';
import { OnlineSession, defaultConfig } from '../src/net/session';
import { setTransport } from '../src/net/transport';
import { realMap } from './fixtures';
import { memoryHub, until } from './hub';

vi.mock('../src/app/maps', async () => {
  const { realMap: rm } = await import('./fixtures');
  return { loadMap: async (id: string) => rm(id), loadIndex: async () => [] };
});

afterEach(() => setTransport(null));

function setup(over: Partial<PaintSettings> = {}): PaintSettings {
  return { mapId: 'europe', seed: 11, bots: 3, tribes: 4, difficulty: 'normal', goal: 0.7, timeLimitMin: 0, humanName: 'Teste', humanStyle: 0, ...over };
}

/** Partida com o humano já nascido numa célula livre e a partida rodando. */
function running(over: Partial<PaintSettings> = {}): PaintGame {
  const g = createPaint(realMap(over.mapId ?? 'europe'), setup(over));
  startPaint(g);
  return g;
}

function ownedCell(g: PaintGame, p: number): number {
  return g.state.own.findIndex((o) => o === p);
}

/** Primeira célula de terra livre vizinha da facção p. */
function freeNeighbor(g: PaintGame, p: number): number {
  const { w } = g.grid;
  for (const b of g.rt.border[p]) for (const n of [b - 1, b + 1, b - w, b + w]) if (g.grid.kind[n] === LAND && g.state.own[n] === -1) return n;
  return -1;
}

describe('grade do PaintWar', () => {
  for (const id of ['europe', 'world', 'archipelago', 'south-america']) {
    it(`${id}: terra perto da meta de células e todo território jogável aparece`, () => {
      const map = realMap(id);
      const g = buildGrid(map, targetCells(map));
      expect(g.landCells).toBeGreaterThan(targetCells(map) * 0.9);
      expect(g.landCells).toBeLessThan(targetCells(map) * 1.1);
      const seen = new Set<number>();
      g.terr.forEach((t, i) => { if (g.kind[i] === LAND) seen.add(t); });
      expect(seen.size).toBe(map.playable.length);
      for (let i = 0; i < g.kind.length; i++) if (g.coast[i]) expect(g.kind[i]).toBe(LAND);
    });
  }
});

describe('regras do PaintWar', () => {
  it('cria bots e tribos já nascidos, separados, e o humano escolhe; sozinho, começa ao nascer', () => {
    const g = createPaint(realMap('europe'), setup());
    const s = g.state;
    expect(s.phase).toBe('spawn');
    expect(s.players.map((p) => p.kind)).toEqual(['human', 'bot', 'bot', 'bot', 'tribe', 'tribe', 'tribe', 'tribe']);
    expect(s.players.slice(1).every((p) => p.spawned && p.cells > 20)).toBe(true);
    expect(new Set(s.players.filter((p) => p.kind === 'tribe').map((p) => p.name)).size).toBe(4);
    // não pode nascer em cima de outro
    expect(checkPaint(g, 0, { type: 'spawn', cell: s.players[1].spawnCell }).ok).toBe(false);
    // na água também não
    expect(checkPaint(g, 0, { type: 'spawn', cell: 0 }).ok).toBe(false);
    let free = -1;
    for (let c = 0; c < s.own.length && free < 0; c += 97) if (g.grid.kind[c] === LAND && !checkPaint(g, 0, { type: 'spawn', cell: c }).ok === false) free = c;
    expect(applyPaint(g, 0, { type: 'spawn', cell: free }).ok).toBe(true);
    expect(s.phase).toBe('running');
    expect(s.players[0].cells).toBeGreaterThan(10);
    // contagem e bordas conferem com uma reconstrução do zero
    const counts = s.players.map((p) => p.cells);
    rebuildRuntime(g);
    expect(s.players.map((p) => p.cells)).toEqual(counts);
  });

  it('expandir gasta tropas e pinta terra livre aos poucos, puxando para o clique', () => {
    const g = running();
    const s = g.state;
    const pl = s.players[0];
    const before = pl.cells;
    const target = freeNeighbor(g, 0);
    const troops0 = pl.troops;
    expect(applyPaint(g, 0, { type: 'attack', cell: target, ratio: 0.5 }).ok).toBe(true);
    expect(pl.troops).toBeCloseTo(troops0 * 0.5, 0);
    expect(s.attacks).toHaveLength(1);
    advancePaint(g, 0.5);
    const mid = pl.cells;
    expect(mid).toBeGreaterThan(before);
    advancePaint(g, 20);
    // ~600 tropas a 2,5 por célula de planície (mais nos terrenos difíceis)
    const gained = pl.cells - before;
    expect(gained).toBeGreaterThan(150);
    expect(gained).toBeLessThan(260);
    expect(s.attacks.filter((a) => a.p === 0)).toHaveLength(0);
  });

  it('proteção: ninguém ataca outra facção no começo, mas as tribos podem ser atacadas', () => {
    const g = running();
    const s = g.state;
    // encosta o humano num bot e numa tribo pintando células de contato
    const bot = 1, tribe = s.players.findIndex((p) => p.kind === 'tribe');
    for (const q of [bot, tribe]) {
      const c = ownedCell(g, q);
      setOwner(g, c + 1 === s.own.length ? c - 1 : c + 1, 0);
    }
    const enemyCell = (q: number) => { for (const b of g.rt.border[0]) for (const n of [b - 1, b + 1, b - g.grid.w, b + g.grid.w]) if (s.own[n] === q) return n; return -1; };
    const r1 = applyPaint(g, 0, { type: 'attack', cell: enemyCell(bot), ratio: 0.3 });
    expect(r1.ok).toBe(false);
    expect(!r1.ok && r1.reason).toMatch(/Proteção/);
    expect(applyPaint(g, 0, { type: 'attack', cell: enemyCell(tribe), ratio: 0.3 }).ok).toBe(true);
    s.timeS = PAINT.protectS + 1;
    expect(applyPaint(g, 0, { type: 'attack', cell: enemyCell(bot), ratio: 0.3 }).ok).toBe(true);
  });

  it('contra outra facção: o custo sobe com a densidade dela e quem leva menos tropas não toma tudo', () => {
    const map = realMap('europe');
    const g = createPaint(map, setup({ bots: 1, tribes: 0, humanName: 'A' }));
    const s = g.state;
    startPaint(g);
    s.timeS = PAINT.protectS + 1;
    s.protectUntilS = 0;
    // duas manchas lado a lado: A à esquerda, B à direita, do mesmo tamanho
    for (let c = 0; c < s.own.length; c++) if (s.own[c] >= 0) setOwner(g, c, -1);
    // procura um retângulo de 60×21 só de terra
    const solid = (x0: number, y0: number) => {
      for (let y = y0 - 10; y <= y0 + 10; y++) for (let x = x0; x < x0 + 60; x++) if (g.grid.kind[y * g.grid.w + x] !== LAND) return false;
      return true;
    };
    let x0 = -1;
    let rowY = 0;
    for (let y = 12; y < g.grid.h - 12 && x0 < 0; y += 3) for (let x = 0; x < g.grid.w - 61 && x0 < 0; x += 2) if (solid(x, y)) { x0 = x; rowY = y; }
    expect(x0).toBeGreaterThanOrEqual(0);
    for (let y = rowY - 10; y <= rowY + 10; y++) {
      for (let x = x0; x < x0 + 60; x++) {
        const c = y * g.grid.w + x;
        if (g.grid.kind[c] === LAND) setOwner(g, c, x < x0 + 30 ? 0 : 1);
      }
    }
    s.players[0].alive = s.players[1].alive = true;
    s.players[1].troops = 6000;
    s.players[0].troops = 3000;
    const enemy = (s.own.findIndex((o, i) => o === 1 && s.own[i - 1] === 0));
    const dens = density(s, 1);
    expect(cellCost(g, enemy, 1)).toBeGreaterThan(cellCost(g, enemy, -1) * 3);
    expect(dens).toBeGreaterThan(5);
    const b0 = s.players[1].cells;
    applyPaint(g, 0, { type: 'attack', cell: enemy, ratio: 1 });
    advancePaint(g, 15);
    // a frente fraca toma algumas células e morre na fronteira
    const lost = b0 - s.players[1].cells;
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(b0 * 0.5);
    expect(s.attacks).toHaveLength(0);
    // o mais forte toma aos poucos: depois de 1 s ainda não acabou
    s.players[0].troops = 0;
    s.players[1].troops = 200_000;
    const a0 = s.players[0].cells;
    applyPaint(g, 1, { type: 'attack', cell: s.own.findIndex((o, i) => o === 0 && s.own[i + 1] === 1), ratio: 1 });
    advancePaint(g, 1);
    expect(s.players[0].cells).toBeGreaterThan(0);
    expect(s.players[0].cells).toBeLessThan(a0);
    advancePaint(g, 60);
    expect(s.players[0].cells).toBeLessThan(a0 * 0.1);
  });

  it('frentes opostas se anulam e recuar devolve parte das tropas', () => {
    const g = running({ bots: 1, tribes: 0 });
    const s = g.state;
    const free = freeNeighbor(g, 0);
    applyPaint(g, 0, { type: 'attack', cell: free, ratio: 0.5 });
    const a = s.attacks[0];
    const t = s.players[0].troops;
    const sent = a.troops;
    expect(applyPaint(g, 0, { type: 'retreat', id: a.id }).ok).toBe(true);
    expect(s.players[0].troops).toBeCloseTo(t + sent * PAINT.fight.retreatKeep, 3);
    expect(applyPaint(g, 1, { type: 'retreat', id: 'f999' }).ok).toBe(false);
  });

  it('obras: só na própria tinta, porto na costa, distância mínima e preço crescente', () => {
    const g = running();
    const s = g.state;
    const pl = s.players[0];
    pl.gold = 100_000;
    const home = pl.spawnCell;
    const cap0 = troopCap(s, 0);
    expect(applyPaint(g, 0, { type: 'build', kind: 'cidade', cell: home }).ok).toBe(true);
    expect(troopCap(s, 0)).toBe(cap0 + PAINT.troops.city);
    expect(applyPaint(g, 0, { type: 'build', kind: 'fabrica', cell: home + 1 }).ok).toBe(false);
    expect(applyPaint(g, 0, { type: 'build', kind: 'cidade', cell: s.players[1].spawnCell }).ok).toBe(false);
    const inland = [...g.rt.border[0]].concat([home]).find((c) => !g.grid.coast[c] && s.own[c] === 0)!;
    expect(applyPaint(g, 0, { type: 'build', kind: 'porto', cell: inland }).ok).toBe(false);
    // cresce um pouco para ter espaço para a segunda cidade
    applyPaint(g, 0, { type: 'attack', cell: freeNeighbor(g, 0), ratio: 1 });
    advancePaint(g, 10);
    pl.gold = 100_000;
    const gold = pl.gold;
    const hx = home % g.grid.w, hy = Math.floor(home / g.grid.w);
    const far = s.own.findIndex((o, c) => o === 0 && Math.hypot((c % g.grid.w) - hx, Math.floor(c / g.grid.w) - hy) > PAINT.build.gap + 1);
    expect(far).toBeGreaterThanOrEqual(0);
    const r = applyPaint(g, 0, { type: 'build', kind: 'cidade', cell: far });
    expect(r.ok).toBe(true);
    expect(gold - pl.gold).toBe(Math.round(PAINT.build.cost.cidade * PAINT.build.growth));
  });

  it('mar: o barco acha caminho pela água, viaja e desembarca virando frente', () => {
    const map = realMap('archipelago');
    const g = createPaint(map, setup({ mapId: 'archipelago', bots: 1, tribes: 0 }));
    const s = g.state;
    // humano numa costa; alvo: uma costa livre longe dele
    const coast = [];
    for (let c = 0; c < s.own.length; c++) if (g.grid.coast[c] && s.own[c] < 0) coast.push(c);
    spawnAt(g, 0, coast[0]);
    startPaint(g);
    const from = s.players[0].spawnCell;
    const fx = from % g.grid.w, fy = Math.floor(from / g.grid.w);
    const far = coast.filter((c) => s.own[c] < 0 && g.grid.terr[c] !== g.grid.terr[from]).sort((a, b) => {
      const da = Math.hypot((a % g.grid.w) - fx, Math.floor(a / g.grid.w) - fy), db = Math.hypot((b % g.grid.w) - fx, Math.floor(b / g.grid.w) - fy);
      return Math.abs(da - 60) - Math.abs(db - 60);
    });
    const target = far.find((c) => seaRoute(g, 0, c))!;
    expect(target).toBeDefined();
    s.players[0].troops = 3000;
    expect(applyPaint(g, 0, { type: 'boat', cell: target, ratio: 0.5 }).ok).toBe(true);
    expect(s.boats).toHaveLength(1);
    const b = s.boats[0];
    expect(b.path.length).toBeGreaterThan(1);
    expect(b.path.every((c) => g.grid.kind[c] === 0)).toBe(true);
    advancePaint(g, b.arriveS - s.timeS + 0.2);
    expect(s.own[target]).toBe(0);
    advancePaint(g, 3);
    expect(s.players[0].cells).toBeGreaterThan(60);
  });

  it('solvente: dissolve a tinta alheia num círculo, cobra ouro e tem recarga', () => {
    const g = running({ bots: 1, tribes: 0 });
    const s = g.state;
    s.timeS = PAINT.protectS + 1;
    s.players[0].gold = 10_000;
    const target = s.players[1].spawnCell;
    const cells1 = s.players[1].cells;
    expect(applyPaint(g, 0, { type: 'solvent', cell: target }).ok).toBe(true);
    expect(s.players[0].gold).toBe(10_000 - PAINT.solvent.cost);
    expect(checkPaint(g, 0, { type: 'solvent', cell: target }).ok).toBe(false);
    advancePaint(g, s.bombs[0].arriveS - s.timeS + 0.2);
    expect(s.own[target]).toBe(-1);
    expect(s.players[1].cells).toBeLessThan(cells1);
  });

  it('comandos malformados são recusados sem mudar o estado', () => {
    const g = running();
    const before = JSON.stringify(snapshotOf(g.state));
    const bad = [null, {}, { type: 'xyz' }, { type: 'attack', cell: -5, ratio: 1 }, { type: 'attack', cell: 1.5, ratio: 1 }, { type: 'build', kind: 'castelo', cell: 10 }, { type: 'spawn', cell: 10 }, { type: 'solvent', cell: 1e9 }];
    for (const cmd of bad) expect(applyPaint(g, 0, cmd as never).ok).toBe(false);
    expect(applyPaint(g, 99, { type: 'attack', cell: 10, ratio: 1 }).ok).toBe(false);
    expect(JSON.stringify(snapshotOf(g.state))).toBe(before);
  });

  it('partida só de bots termina com um vencedor, sem tropas negativas', () => {
    const g = createPaint(realMap('europe'), setup({ humanName: '', bots: 6, tribes: 8, seed: 5 }));
    startPaint(g);
    let minTroops = Infinity;
    for (let i = 0; i < 90 && g.state.phase === 'running'; i++) {
      runPaint(g, 10);
      for (const p of g.state.players) minTroops = Math.min(minTroops, p.troops);
    }
    expect(minTroops).toBeGreaterThanOrEqual(0);
    expect(g.state.phase).toBe('ended');
    expect(g.state.winner?.players).toHaveLength(1);
    expect(g.state.timeS).toBeLessThan(900);
    const counts = g.state.players.map((p) => p.cells);
    rebuildRuntime(g);
    expect(g.state.players.map((p) => p.cells)).toEqual(counts);
  }, 60_000);
});

describe('PaintWar em rede', () => {
  it('sequências de dono e diferenças deixam o cliente igual ao anfitrião', () => {
    const map = realMap('europe');
    const host = createPaint(map, setup({ humanName: '', bots: 5, tribes: 6, seed: 3 }));
    startPaint(host);
    const own = host.state.own;
    expect(decodeOwners(encodeOwners(own), own.length)).toEqual(own);
    const enc = new PaintDiffEncoder();
    const snap = JSON.parse(JSON.stringify(snapshotOf(host.state)));
    enc.reset(host.state);
    const client = makePaintGame(map, stateFromSnap(snap, gridFor(map).kind.length));
    let bytes = 0;
    for (let i = 0; i < 240; i++) {
      runPaint(host, 0.25);
      const d = JSON.stringify(enc.diff(host.state));
      bytes += d.length;
      applyPaintDiff(client, JSON.parse(d));
    }
    expect(client.state.own).toEqual(host.state.own);
    expect(client.state.players.map((p) => p.cells)).toEqual(host.state.players.map((p) => p.cells));
    expect(client.state.players.map((p) => Math.round(p.troops))).toEqual(host.state.players.map((p) => Math.round(p.troops)));
    expect(client.state.attacks.map((a) => a.id)).toEqual(host.state.attacks.map((a) => a.id));
    expect(client.state.buildings).toEqual(JSON.parse(JSON.stringify(host.state.buildings)));
    expect(client.state.timeS).toBe(host.state.timeS);
    // tráfego médio abaixo de 30 KB/s (4 diferenças por segundo)
    expect((bytes / 240) * 4).toBeLessThan(30_000);
  });

  it('sala online de PaintWar: entra por código, escolhe o lugar, joga e o comando do cliente vale no anfitrião', async () => {
    setTransport(memoryHub());
    const a = new OnlineSession();
    const b = new OnlineSession();
    let hostGame: PaintHost | null = null;
    let clientGame: PaintHost | null = null;
    a.onLaunch = (h) => { hostGame = h as PaintHost; };
    b.onLaunch = (h) => { clientGame = h as PaintHost; };
    await a.createRoom({ name: 'Ana', style: 1 }, { ...defaultConfig('paintwar', false), mapId: 'europe', bots: 2 }, '654321');
    await b.joinCode({ name: 'Bia', style: 3 }, '654321');
    await until(() => b.v.stage === 'lobby' && a.v.members.length === 2);
    expect(b.v.config.mode).toBe('paintwar');
    a.startMatch();
    await until(() => hostGame !== null && clientGame !== null, 8000);
    const hg = hostGame! as PaintHost, cg = clientGame! as PaintHost;
    expect(hg.kind).toBe('paint');
    expect(cg.kind).toBe('paint');
    expect(cg.me).toBe(1);
    expect(hg.game.state.phase).toBe('spawn');
    // os dois escolhem: a partida começa sem esperar o relógio
    const free = (g: PaintGame, skip: number) => {
      for (let c = skip; c < g.state.own.length; c += 13) if (checkPaint(g, 0, { type: 'spawn', cell: c }).ok && checkPaint(g, 1, { type: 'spawn', cell: c }).ok) return c;
      return -1;
    };
    expect(hg.dispatch({ type: 'spawn', cell: free(hg.game, 1000) }).ok).toBe(true);
    await until(() => cg.game.state.players[0].spawned, 3000);
    const mine = free(cg.game, 40_000);
    expect(cg.dispatch({ type: 'spawn', cell: mine }).ok).toBe(true);
    await until(() => hg.game.state.phase === 'running', 4000);
    await until(() => cg.game.state.phase === 'running' && cg.game.state.own[mine] === 1, 4000);
    // o cliente expande; o anfitrião aplica e a tinta volta para o cliente
    const target = freeNeighbor(cg.game, 1);
    const c0 = hg.game.state.players[1].cells;
    expect(cg.dispatch({ type: 'attack', cell: target, ratio: 0.5 }).ok).toBe(true);
    await until(() => hg.game.state.attacks.some((x) => x.p === 1), 3000);
    await until(() => cg.game.state.players[1].cells > c0 + 10, 6000);
    // recusa do anfitrião chega como aviso: obra fora da própria tinta
    const notes: string[] = [];
    cg.onNotice = (t) => notes.push(t);
    cg.game.state.players[1].gold = 99_999;
    hg.game.state.players[1].gold = 0;
    expect(cg.dispatch({ type: 'build', kind: 'cidade', cell: mine }).ok).toBe(true);
    await until(() => notes.length > 0, 3000);
    expect(notes[0]).toMatch(/ouro/);
    // quem sai vira bot
    b.leave();
    await until(() => hg.game.state.players[1].kind === 'bot', 3000);
    a.leave();
  }, 30_000);
});
