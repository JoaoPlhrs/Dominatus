// Grade do PaintWar: o mapa vira uma malha de células quadradas. Cada célula
// de terra jogável guarda o território (só para nome e terreno) e o custo de
// avançar por ela. As fronteiras dos territórios não contam para a disputa:
// a tinta avança célula a célula por cima delas.
//
// A grade é derivada só do mapa, então anfitrião e clientes chegam à mesma
// grade sem precisar enviá-la.
import type { TerrainId } from '../config/terrain';
import type { GameMap } from '../map/graph';

/** 0 = água, 1 = terra jogável, 2 = terra fora do jogo (intransponível) */
export const WATER = 0;
export const LAND = 1;
export const INERT = 2;

export interface PaintGrid {
  mapId: string;
  /** colunas e linhas */
  w: number;
  h: number;
  /** lado da célula em unidades do mapa */
  cell: number;
  kind: Uint8Array;
  /** território de cada célula (−1 na água) */
  terr: Int16Array;
  /** custo relativo de avançar pela célula (1 = planície) */
  cost: Float32Array;
  /** terra jogável que toca a água */
  coast: Uint8Array;
  /** células de terra jogável */
  landCells: number;
  /** terreno de cada território (o mais comum nas fronteiras dele) */
  terrain: TerrainId[];
}

/** Custo de avançar por terreno (multiplica tropas gastas e reduz o ritmo). */
export const TERRAIN_COST: Record<TerrainId, number> = {
  planicie: 1,
  floresta: 1.25,
  colinas: 1.3,
  planalto: 1.2,
  montanha: 1.7,
  deserto: 1.15,
  pantano: 1.4,
  tundra: 1.3,
  estreito: 1,
  travessia: 1,
};

/** Nome do terreno como aparece na dica do mapa. */
export const TERRAIN_NAME: Record<TerrainId, string> = {
  planicie: 'Planície',
  floresta: 'Floresta',
  colinas: 'Colinas',
  planalto: 'Planalto',
  montanha: 'Serra',
  deserto: 'Deserto',
  pantano: 'Alagado',
  tundra: 'Tundra',
  estreito: 'Planície',
  travessia: 'Planície',
};

function ringArea(r: number[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += (r[j] + r[i]) * (r[j + 1] - r[i + 1]);
  return Math.abs(a) / 2;
}

/** Quantas células de terra a grade deve ter (o mapa-múndi ganha mais). */
export function targetCells(map: GameMap): number {
  return map.playable.length > 200 ? 300_000 : 240_000;
}

const cache = new Map<string, PaintGrid>();

export function gridFor(map: GameMap, target = targetCells(map)): PaintGrid {
  const key = `${map.id}:${target}`;
  let g = cache.get(key);
  if (!g) {
    g = buildGrid(map, target);
    cache.set(key, g);
  }
  return g;
}

export function buildGrid(map: GameMap, target: number): PaintGrid {
  let area = 0;
  for (const t of map.playable) for (const r of map.territories[t].rings) area += ringArea(r);
  const cell = Math.max(1, Math.sqrt(area / target));
  const w = Math.ceil(map.width / cell);
  const h = Math.ceil(map.height / cell);
  const n = w * h;
  const kind = new Uint8Array(n);
  const terr = new Int16Array(n).fill(-1);

  // preenchimento por linhas de varredura no centro de cada célula (par-ímpar
  // sobre todos os anéis do território, o que respeita lagos e buracos)
  const xs: number[] = [];
  const fill = (ti: number, k: number) => {
    const info = map.territories[ti];
    const [, y0, , y1] = info.bbox;
    const r0 = Math.max(0, Math.floor(y0 / cell - 0.5)), r1 = Math.min(h - 1, Math.ceil(y1 / cell - 0.5));
    let any = false;
    for (let row = r0; row <= r1; row++) {
      const y = (row + 0.5) * cell;
      xs.length = 0;
      for (const ring of info.rings) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const ya = ring[j + 1], yb = ring[i + 1];
          if ((ya > y) === (yb > y)) continue;
          const xa = ring[j], xb = ring[i];
          xs.push(xa + ((y - ya) / (yb - ya)) * (xb - xa));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const c0 = Math.max(0, Math.ceil(xs[i] / cell - 0.5)), c1 = Math.min(w - 1, Math.floor(xs[i + 1] / cell - 0.5));
        for (let c = c0; c <= c1; c++) {
          const idx = row * w + c;
          // terra jogável vence terra inerte no mesmo ponto
          if (kind[idx] === LAND && k === INERT) continue;
          kind[idx] = k;
          terr[idx] = ti;
          any = true;
        }
      }
    }
    // ilhas menores que uma célula: ao menos a célula do rótulo
    if (!any && k === LAND) {
      const c = Math.min(w - 1, Math.max(0, Math.floor(info.lx / cell))), row = Math.min(h - 1, Math.max(0, Math.floor(info.ly / cell)));
      const idx = row * w + c;
      if (kind[idx] !== LAND) { kind[idx] = LAND; terr[idx] = ti; }
    }
  };
  map.territories.forEach((t, i) => { if (!t.playable) fill(i, INERT); });
  for (const t of map.playable) fill(t, LAND);

  // terreno de cada território: o mais comum (por extensão) nas fronteiras
  const weight = map.territories.map(() => new Map<TerrainId, number>());
  for (const s of map.sectors) {
    if (s.kind !== 'land') continue;
    for (const t of [s.a, s.b]) weight[t].set(s.terrain, (weight[t].get(s.terrain) ?? 0) + s.km);
  }
  const terrain: TerrainId[] = weight.map((m) => {
    let best: TerrainId = 'planicie', bw = -1;
    for (const [k, v] of m) if (v > bw) { bw = v; best = k; }
    return best;
  });

  const cost = new Float32Array(n);
  const coast = new Uint8Array(n);
  let landCells = 0;
  for (let i = 0; i < n; i++) {
    if (kind[i] !== LAND) continue;
    landCells++;
    cost[i] = TERRAIN_COST[terrain[terr[i]]] ?? 1;
    const x = i % w, y = (i - x) / w;
    if ((x > 0 && kind[i - 1] === WATER) || (x < w - 1 && kind[i + 1] === WATER) || (y > 0 && kind[i - w] === WATER) || (y < h - 1 && kind[i + w] === WATER)) coast[i] = 1;
  }
  return { mapId: map.id, w, h, cell, kind, terr, cost, coast, landCells, terrain };
}

/** Célula que contém um ponto do mapa (ou −1 fora da grade). */
export function cellAt(g: PaintGrid, mx: number, my: number): number {
  const x = Math.floor(mx / g.cell), y = Math.floor(my / g.cell);
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return -1;
  return y * g.w + x;
}

/** Centro da célula em unidades do mapa. */
export function cellCenter(g: PaintGrid, c: number): [number, number] {
  const x = c % g.w;
  return [(x + 0.5) * g.cell, ((c - x) / g.w + 0.5) * g.cell];
}

/** Os até quatro vizinhos de uma célula (escreve em out e devolve quantos). */
export function neighbors(g: PaintGrid, c: number, out: Int32Array): number {
  const w = g.w;
  const x = c % w;
  let k = 0;
  if (x > 0) out[k++] = c - 1;
  if (x < w - 1) out[k++] = c + 1;
  if (c >= w) out[k++] = c - w;
  if (c + w < g.kind.length) out[k++] = c + w;
  return k;
}
