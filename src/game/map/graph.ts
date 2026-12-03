// Converte o JSON do mapa no grafo usado pelo motor: territórios por índice,
// setores de fronteira com IDs estáveis e ligações (terra ou mar).
import { RULES } from '../config/rules';
import type { TerrainId } from '../config/terrain';
import type { MapCountryJSON, MapJSON } from './types';

export type SectorKind = 'land' | 'estreito' | 'travessia';

export interface Sector {
  id: string;
  a: number;
  b: number;
  km: number;
  terrain: TerrainId;
  kind: SectorKind;
  pts: number[];
  mx: number;
  my: number;
}

export interface Link {
  to: number;
  sectors: Sector[];
  sea: boolean;
  /** distância entre os pontos de rótulo, passando pela travessia se houver */
  dist: number;
}

export interface TerritoryInfo {
  idx: number;
  id: string;
  name: string;
  country: string;
  iso: string;
  continent: string;
  playable: boolean;
  area: number;
  popM: number;
  incomeGroup: number;
  econIndex: number;
  coastal: boolean;
  lx: number;
  ly: number;
  lr: number;
  bbox: [number, number, number, number];
  rings: number[][];
}

export interface GameMap {
  id: string;
  name: string;
  blurb: string;
  source: string;
  width: number;
  height: number;
  victoryShare: number;
  outline: number[];
  territories: TerritoryInfo[];
  playable: number[];
  sectors: Sector[];
  sectorById: Map<string, Sector>;
  links: Link[][];
  countries: MapCountryJSON[];
  byId: Map<string, number>;
  /** unidades de mapa por segundo em terra */
  landUnitsPerS: number;
  /** quantos territórios deste mapa valem por um "território-padrão" (≈ 240 por mapa).
   *  No Mundo XL os territórios são estados pequenos: custos e bônus por
   *  território são divididos por este fator para o império não desabar. */
  unitScale: number;
}

function midpoint(pts: number[]): [number, number] {
  // ponto no meio do comprimento da linha
  let total = 0;
  const seg: number[] = [];
  for (let i = 2; i < pts.length; i += 2) {
    const d = Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    seg.push(d);
    total += d;
  }
  if (total === 0) return [pts[0], pts[1]];
  let acc = 0;
  for (let k = 0; k < seg.length; k++) {
    if (acc + seg[k] >= total / 2) {
      const t = (total / 2 - acc) / (seg[k] || 1);
      const i = (k + 1) * 2;
      return [pts[i - 2] + (pts[i] - pts[i - 2]) * t, pts[i - 1] + (pts[i + 1] - pts[i - 1]) * t];
    }
    acc += seg[k];
  }
  return [pts[pts.length - 2], pts[pts.length - 1]];
}

export function buildGameMap(json: MapJSON): GameMap {
  const econ = RULES.economy.econIndexByIncome;
  const territories: TerritoryInfo[] = json.territories.map((t, idx) => ({
    idx,
    id: t.id,
    name: t.name,
    country: t.country,
    iso: t.iso,
    continent: t.continent,
    playable: t.playable,
    area: t.area,
    popM: Math.max(0.05, t.popM),
    incomeGroup: t.income,
    econIndex: econ[Math.min(econ.length, Math.max(1, t.income || 3)) - 1],
    coastal: t.coastal,
    lx: t.label[0],
    ly: t.label[1],
    lr: t.label[2],
    bbox: t.bbox,
    rings: t.rings,
  }));
  const n = territories.length;
  const links: Link[][] = Array.from({ length: n }, () => []);
  const sectors: Sector[] = [];
  const sectorById = new Map<string, Sector>();
  const add = (s: Sector) => { sectors.push(s); sectorById.set(s.id, s); };

  for (const b of json.borders) {
    if (!territories[b.a]?.playable || !territories[b.b]?.playable) continue;
    const list: Sector[] = b.sectors.map((s) => {
      const [mx, my] = midpoint(s.pts);
      const sec: Sector = { id: s.id, a: b.a, b: b.b, km: s.km, terrain: s.terrain, kind: 'land', pts: s.pts, mx, my };
      add(sec);
      return sec;
    });
    if (!list.length) continue;
    const ta = territories[b.a], tb = territories[b.b];
    const dist = Math.hypot(ta.lx - tb.lx, ta.ly - tb.ly);
    links[b.a].push({ to: b.b, sectors: list, sea: false, dist });
    links[b.b].push({ to: b.a, sectors: list, sea: false, dist });
  }
  json.seaLinks.forEach((l, i) => {
    if (!territories[l.a]?.playable || !territories[l.b]?.playable) return;
    const [x1, y1, x2, y2] = l.pts;
    const sec: Sector = {
      id: `m${i + 1}`, a: l.a, b: l.b, km: l.km, terrain: l.kind, kind: l.kind,
      pts: [x1, y1, x2, y2], mx: (x1 + x2) / 2, my: (y1 + y2) / 2,
    };
    add(sec);
    const ta = territories[l.a], tb = territories[l.b];
    const dist = Math.hypot(ta.lx - x1, ta.ly - y1) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(tb.lx - x2, tb.ly - y2);
    links[l.a].push({ to: l.b, sectors: [sec], sea: true, dist });
    links[l.b].push({ to: l.a, sectors: [sec], sea: true, dist });
  });

  const byId = new Map<string, number>();
  territories.forEach((t) => byId.set(t.id, t.idx));
  return {
    id: json.id,
    name: json.name,
    blurb: json.blurb,
    source: json.source,
    width: json.width,
    height: json.height,
    victoryShare: json.victoryShare,
    outline: json.outline,
    territories,
    playable: territories.filter((t) => t.playable).map((t) => t.idx),
    unitScale: Math.max(1, territories.filter((t) => t.playable).length / 240),
    sectors,
    sectorById,
    links,
    countries: json.countries,
    byId,
    landUnitsPerS: (json.width * RULES.mobility.landSpeed) / 60,
  };
}

export function linkBetween(map: GameMap, a: number, b: number): Link | undefined {
  return map.links[a].find((l) => l.to === b);
}

/** Território do lado oposto de um setor. */
export function otherSide(s: Sector, t: number): number {
  return s.a === t ? s.b : s.a;
}

const DIRS = ['leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste', 'norte', 'nordeste'];

/** Nome de exibição de um setor visto a partir do território-alvo. */
export function sectorName(map: GameMap, s: Sector, target: number): string {
  if (s.kind !== 'land') {
    const from = map.territories[otherSide(s, target)];
    return `${s.kind === 'estreito' ? 'Estreito' : 'Travessia'} de ${from.name}`;
  }
  const t = map.territories[target];
  const ang = Math.atan2(s.my - t.ly, s.mx - t.lx); // y cresce para baixo
  const k = (Math.round(ang / (Math.PI / 4)) + 8) % 8;
  return `Setor ${DIRS[k]}`;
}
