#!/usr/bin/env node
// Gera os mapas jogáveis de Dominatus a partir do Natural Earth (domínio público).
//
//   node scripts/maps/build-maps.mjs            # todos os mapas
//   node scripts/maps/build-maps.mjs --only=world
//
// Etapas por mapa:
//  1. seleciona subdivisões admin-1 e atribui cada uma a uma "unidade" de jogo
//  2. recorta/simplifica com mapshaper (topologia preservada) e separa as partes
//  3. limpa partes: ilhas minúsculas saem, exclaves pequenos são absorvidos,
//     partes distantes grandes viram territórios próprios
//  4. funde unidades pequenas (micro-Estados, subdivisões pequenas)
//  5. dissolve as unidades em territórios e calcula topologia (fronteiras e costas)
//  6. divide cada fronteira em setores, procura travessias marítimas,
//     projeta e grava public/maps/<id>.json
//
// Nada aqui copia dados de outros jogos: só Natural Earth + regras próprias.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';
import { geoEqualEarth, geoConicEqualArea } from 'd3-geo';
import { topology } from 'topojson-server';
import polylabel from 'polylabel';
import { WORLD_GROUPS, COUNTRY_NAME_OVERRIDES, FAR_PART_NAMES, REGION_UNITS, NAME_TRANSLATIONS, ptBR } from './groups.mjs';
import { MAP_CONFIGS, MAP_ORDER } from './maps.config.mjs';
import { FICTIONAL_SPECS, fictionalSource } from './archipelago.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const CACHE = path.join(HERE, '.cache');
const OUT = path.join(ROOT, 'public/maps');
const R = 6371;
const NE_BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const SOURCES = [
  'ne_10m_admin_1_states_provinces.geojson',
  'ne_50m_admin_0_countries.geojson',
  'ne_50m_geography_regions_polys.geojson',
  'ne_10m_populated_places_simple.geojson',
];

// Unidades admin-0 que existem só no admin-1 (bases, atóis) são encaixadas no
// país em volta. Crimeia e Sebastopol seguem a fronteira reconhecida pela ONU.
// Entidades de facto sem reconhecimento amplo seguem o Estado-membro da ONU.
const ADM0_REMAP = { ESB: 'CYP', WSB: 'CYP', USG: 'CUB', KAB: 'KAZ', GIB: 'ESP', CYN: 'CYP', SOL: 'SOM' };
const ADMIN1_REMAP = { 'UA-43': 'UKR', 'UA-40': 'UKR' };

// Correções pontuais de nomes de subdivisões (código ISO 3166-2 -> nome).
const NAME_FIXES = {
  'BR-DF': 'Distrito Federal',
  'UA-43': 'Crimeia',
  'UA-40': 'Sebastopol',
};

// O NAME_PT do Natural Earth às vezes traz preposições soltas ("da Jämtland").
function cleanName(pt, native) {
  let n = (pt || '').trim();
  n = n.replace(/^(de|da|do|dos|das)\s+/i, '');
  n = n.replace(/^(Voblast|Voivodia|Província|Região|Distrito|Oblast|Krai|Condado|Prefeitura|Departamento|Governadoria|Emirado)\s+(de|da|do|das|dos)\s+/i, '');
  if (!n || n.length < 3) n = (native || '').trim();
  return n;
}

const CONTINENT_PT = {
  Africa: 'África', Asia: 'Ásia', Europe: 'Europa', 'North America': 'América do Norte',
  'South America': 'América do Sul', Oceania: 'Oceania', 'Seven seas (open ocean)': 'Oceano',
  Antarctica: 'Antártida',
};

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));

// ---------------------------------------------------------------- utilidades

function log(...m) { console.log('[maps]', ...m); }

function ensureSources() {
  fs.mkdirSync(CACHE, { recursive: true });
  for (const f of SOURCES) {
    const p = path.join(CACHE, f);
    if (fs.existsSync(p)) continue;
    log('baixando', f);
    // curl respeita o proxy do ambiente; fetch do Node nem sempre.
    execFileSync('curl', ['-sS', '-L', '-m', '600', '-o', p, NE_BASE + f], { stdio: 'inherit' });
  }
}

const readJSON = (f) => JSON.parse(fs.readFileSync(path.join(CACHE, f), 'utf8'));

const toRad = Math.PI / 180;
function haversine(a, b) {
  const dLat = (b[1] - a[1]) * toRad;
  const dLon = (b[0] - a[0]) * toRad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function lineLengthKm(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += haversine(pts[i - 1], pts[i]);
  return L;
}

// Área em km² via projeção equivalente (Equal Earth com raio da Terra em km).
const areaProj = geoEqualEarth().scale(R).translate([0, 0]);
function ringAreaKm2(ring) {
  let s = 0;
  let prev = areaProj(ring[ring.length - 1]);
  for (const c of ring) {
    const p = areaProj(c);
    s += prev[0] * p[1] - p[0] * prev[1];
    prev = p;
  }
  return Math.abs(s / 2);
}
function polygonAreaKm2(rings) {
  let a = ringAreaKm2(rings[0]);
  for (let i = 1; i < rings.length; i++) a -= ringAreaKm2(rings[i]);
  return Math.max(0, a);
}

function geomPolygons(g) {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

function bboxOfRings(rings) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) {
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

function bboxGapKm(a, b) {
  // distância aproximada entre duas caixas lon/lat (considera a volta no antimeridiano)
  const gap = (s) => Math.max(0, Math.max(a[0] + s, b[0]) - Math.min(a[2] + s, b[2]));
  const dx = Math.min(gap(0), gap(360), gap(-360));
  const dy = Math.max(0, Math.max(a[1], b[1]) - Math.min(a[3], b[3]));
  const lat = Math.max(Math.abs(a[1]), Math.abs(a[3]), Math.abs(b[1]), Math.abs(b[3]));
  const kx = 111.32 * Math.cos(Math.min(lat, 89) * toRad);
  return Math.hypot(dx * kx, dy * 110.6);
}

function sample(arr, max) {
  if (arr.length <= max) return arr;
  const out = [];
  const step = arr.length / max;
  for (let i = 0; i < max; i++) out.push(arr[Math.floor(i * step)]);
  return out;
}

function minVertexDistance(va, vb) {
  let best = Infinity;
  let pair = null;
  for (const a of va) {
    for (const b of vb) {
      // filtro barato antes do haversine
      const dLat = Math.abs(a[1] - b[1]) * 110.6;
      if (dLat > best) continue;
      const d = haversine(a, b);
      if (d < best) { best = d; pair = [a, b]; }
    }
  }
  return { d: best, pair };
}

function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function pointInRings(pt, rings) {
  const [x, y] = pt;
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

class UnionFind {
  constructor(n) { this.p = Array.from({ length: n }, (_, i) => i); }
  find(i) { while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]]; i = this.p[i]; } return i; }
  union(a, b) { a = this.find(a); b = this.find(b); if (a !== b) this.p[b] = a; }
}

async function ms(cmd, input) {
  const out = await mapshaper.applyCommands(cmd, { 'in.json': input });
  return JSON.parse(out['out.json']);
}

// Lê a topologia (sem quantização) e devolve, para cada arco, as geometrias que o usam.
function analyzeTopology(fc) {
  const topo = topology({ f: fc });
  const geoms = topo.objects.f.geometries;
  const arcs = topo.arcs; // coordenadas absolutas
  const users = arcs.map(() => []);
  const walk = (a, gi) => {
    if (typeof a === 'number') { users[a < 0 ? ~a : a].push(gi); return; }
    for (const x of a) walk(x, gi);
  };
  geoms.forEach((g, gi) => { if (g.arcs) walk(g.arcs, gi); });
  const lengths = arcs.map((a) => lineLengthKm(a));
  return { arcs, users, lengths, geoms };
}

// ------------------------------------------------------------ dados-base

function loadData() {
  ensureSources();
  log('lendo Natural Earth…');
  const admin1 = readJSON(SOURCES[0]);
  const admin0 = readJSON(SOURCES[1]);
  const geo = readJSON(SOURCES[2]);
  const places = readJSON(SOURCES[3]);
  const countries = new Map();
  for (const f of admin0.features) {
    const p = f.properties;
    const code = p.ADM0_A3;
    countries.set(code, {
      code,
      name: ptBR(COUNTRY_NAME_OVERRIDES[code] || NAME_TRANSLATIONS[p.NAME_PT] || p.NAME_PT || p.NAME),
      pop: p.POP_EST || 0,
      gdp: p.GDP_MD || 0,
      income: parseInt(String(p.INCOME_GRP || '5'), 10) || 5,
      continent: p.CONTINENT,
      subregion: p.SUBREGION,
    });
  }
  const terrainPolys = [];
  const TERRAIN_OF = {
    'Range/mtn': 'montanha', Desert: 'deserto', Tundra: 'tundra', Wetlands: 'pantano', Delta: 'pantano',
    Plateau: 'planalto', Plain: 'planicie', Lowland: 'planicie', Basin: 'planicie', Foothills: 'colinas', Valley: 'colinas',
  };
  const PRIORITY = { montanha: 6, deserto: 5, tundra: 5, pantano: 4, planalto: 3, colinas: 2, planicie: 1 };
  for (const f of geo.features) {
    const t = TERRAIN_OF[f.properties.FEATURECLA];
    if (!t) continue;
    for (const rings of geomPolygons(f.geometry)) terrainPolys.push({ t, pr: PRIORITY[t], rings, bb: bboxOfRings(rings) });
  }
  const cities = places.features
    .map((f) => ({ c: f.geometry.coordinates, pop: f.properties.pop_max || 0 }))
    .filter((c) => c.pop > 0);
  return { admin1, countries, terrainPolys, cities };
}

function terrainAt(data, lonlat, key) {
  let best = null;
  for (const tp of data.terrainPolys) {
    const [x0, y0, x1, y1] = tp.bb;
    if (lonlat[0] < x0 || lonlat[0] > x1 || lonlat[1] < y0 || lonlat[1] > y1) continue;
    if (pointInRings(lonlat, tp.rings) && (!best || tp.pr > best.pr)) best = tp;
  }
  if (best) return best.t;
  const lat = Math.abs(lonlat[1]);
  const h = hash32(key) % 100;
  if (lat > 63) return 'tundra';
  if (lat < 13) return h < 70 ? 'floresta' : 'planicie';
  if (lat > 48) return h < 45 ? 'floresta' : h < 80 ? 'planicie' : 'colinas';
  return h < 45 ? 'planicie' : h < 72 ? 'colinas' : 'floresta';
}

// --------------------------------------------------------------- pipeline

function bboxIntersects(a, b) { return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]); }

function selectFeatures(cfg, data) {
  const feats = [];
  const regional = Boolean(cfg.bbox);
  const margin = regional ? [cfg.bbox[0] - 3, cfg.bbox[1] - 3, cfg.bbox[2] + 3, cfg.bbox[3] + 3] : null;
  for (const f of data.admin1.features) {
    const p = f.properties;
    let adm0 = ADM0_REMAP[p.adm0_a3] || p.adm0_a3;
    if (ADMIN1_REMAP[p.iso_3166_2]) adm0 = ADMIN1_REMAP[p.iso_3166_2];
    if (adm0 === 'ATA' || cfg.exclude?.includes(adm0)) continue;
    if (!f.geometry) continue;
    const polys = geomPolygons(f.geometry);
    if (!polys.length) continue;
    if (margin) {
      const bb = bboxOfRings(polys.flatMap((x) => x));
      if (!bboxIntersects(bb, margin)) continue;
    }
    const country = data.countries.get(adm0);
    const groups = WORLD_GROUPS[adm0];
    const group = groups ? groups.find((g) => g.codes.includes(p.iso_3166_2))?.id || '' : '';
    const remapped = Boolean(ADMIN1_REMAP[p.iso_3166_2]);
    const props = {
      adm0,
      group,
      name: ADM0_REMAP[p.adm0_a3] ? '' : NAME_FIXES[p.iso_3166_2] || cleanName(p.name_pt, p.name),
      nameNative: ADM0_REMAP[p.adm0_a3] ? '' : p.name || '',
      region: remapped ? '' : p.region || '',
      code: p.iso_3166_2 || p.adm1_code || '',
      a1: p.adm1_code || p.iso_3166_2 || `${adm0}-${feats.length}`,
      continent: country?.continent || 'Unknown',
    };
    feats.push({ type: 'Feature', properties: props, geometry: f.geometry });
  }
  // Subdivisões sem grupo em países agrupados: herdam o grupo da vizinha mais próxima.
  const centroid = (f) => { const b = bboxOfRings(geomPolygons(f.geometry).flatMap((x) => x)); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  for (const f of feats) {
    if (!WORLD_GROUPS[f.properties.adm0] || f.properties.group) continue;
    const c = centroid(f);
    let best = null, bd = Infinity;
    for (const g of feats) {
      if (g.properties.adm0 !== f.properties.adm0 || !g.properties.group) continue;
      const d = haversine(c, centroid(g));
      if (d < bd) { bd = d; best = g; }
    }
    if (best) f.properties.group = best.properties.group;
  }
  for (const f of feats) {
    const p = f.properties;
    p.ctx = !cfg.playable(p);
    const ov = cfg.countryOverrides?.[p.adm0];
    if (p.ctx) p.uk = `ctx:${p.adm0}`;
    else if (!(regional || cfg.admin1) || ov?.groups === 'world') p.uk = p.group ? `${p.adm0}-${p.group}` : p.adm0;
    else if (!cfg.skipRegionUnits?.includes(p.adm0) && REGION_UNITS[p.adm0] && (REGION_UNITS[p.adm0][p.region] ?? REGION_UNITS[p.adm0]['*'])) {
      const rn = REGION_UNITS[p.adm0][p.region] ?? REGION_UNITS[p.adm0]['*'];
      p.uk = `${p.adm0}:R-${rn}`;
      p.name = rn;
      p.region = '';
    } else p.uk = `${p.adm0}:${p.a1}`;
  }
  return feats;
}

function buildParts(cfg, partsFc) {
  const parts = partsFc.features.map((f, i) => {
    const rings = f.geometry.coordinates;
    return {
      i,
      props: f.properties,
      rings,
      area: polygonAreaKm2(rings),
      bb: bboxOfRings([rings[0]]),
      verts: sample(rings[0], 400),
      uk: f.properties.uk,
    };
  });
  return parts;
}

function adjacencyFromTopo(fc) {
  const t = analyzeTopology(fc);
  const adj = new Map(); // "i|j" -> km
  t.users.forEach((u, ai) => {
    const uniq = [...new Set(u)];
    if (uniq.length === 2) {
      const [a, b] = uniq.sort((x, y) => x - y);
      const k = `${a}|${b}`;
      adj.set(k, (adj.get(k) || 0) + t.lengths[ai]);
    }
  });
  const nb = Array.from({ length: fc.features.length }, () => new Map());
  for (const [k, km] of adj) {
    const [a, b] = k.split('|').map(Number);
    nb[a].set(b, km);
    nb[b].set(a, km);
  }
  return { nb, topo: t };
}

function cleanupParts(cfg, parts, nb) {
  // 1) ilhas minúsculas isoladas
  for (const p of parts) {
    if (p.area < cfg.tinyIslandKm2 && nb[p.i].size === 0) p.drop = true;
  }
  // 2) por unidade: massas de terra -> agrupamento por proximidade
  const byUnit = new Map();
  for (const p of parts) if (!p.drop) (byUnit.get(p.uk) || byUnit.set(p.uk, []).get(p.uk)).push(p);
  let farCount = 0;
  for (const [uk, list] of byUnit) {
    if (uk.startsWith('ctx:')) continue;
    const idx = new Map(list.map((p, k) => [p.i, k]));
    const uf = new UnionFind(list.length);
    list.forEach((p, k) => { for (const j of nb[p.i].keys()) if (idx.has(j)) uf.union(k, idx.get(j)); });
    const masses = new Map();
    list.forEach((p, k) => { const r = uf.find(k); (masses.get(r) || masses.set(r, []).get(r)).push(p); });
    const ms_ = [...masses.values()].map((ps) => ({
      ps,
      area: ps.reduce((s, p) => s + p.area, 0),
      bb: ps.reduce((b, p) => [Math.min(b[0], p.bb[0]), Math.min(b[1], p.bb[1]), Math.max(b[2], p.bb[2]), Math.max(b[3], p.bb[3])], [Infinity, Infinity, -Infinity, -Infinity]),
      verts: sample(ps.flatMap((p) => p.verts), 500),
    }));
    if (ms_.length === 1) continue;
    const uf2 = new UnionFind(ms_.length);
    for (let a = 0; a < ms_.length; a++) {
      for (let b = a + 1; b < ms_.length; b++) {
        if (bboxGapKm(ms_[a].bb, ms_[b].bb) > cfg.clusterKm) continue;
        if (minVertexDistance(ms_[a].verts, ms_[b].verts).d <= cfg.clusterKm) uf2.union(a, b);
      }
    }
    const clusters = new Map();
    ms_.forEach((m, k) => { const r = uf2.find(k); (clusters.get(r) || clusters.set(r, []).get(r)).push(m); });
    const cl = [...clusters.values()].map((m) => ({ ps: m.flatMap((x) => x.ps), area: m.reduce((s, x) => s + x.area, 0) }));
    cl.sort((a, b) => b.area - a.area);
    for (let c = 1; c < cl.length; c++) {
      const cluster = cl[c];
      // vizinhos de outras unidades?
      const border = new Map();
      for (const p of cluster.ps) for (const [j, km] of nb[p.i]) {
        const other = parts[j];
        if (other.uk !== uk && !other.drop) border.set(other.uk, (border.get(other.uk) || 0) + km);
      }
      if (cluster.area < cfg.minFarKm2) {
        if (border.size) {
          const target = [...border.entries()].sort((a, b) => b[1] - a[1])[0][0];
          for (const p of cluster.ps) p.uk = target;
        } else {
          for (const p of cluster.ps) p.drop = true;
        }
      } else {
        farCount++;
        const largest = cluster.ps.slice().sort((a, b) => b.area - a.area)[0].props;
        const nm = FAR_PART_NAMES[largest.nameNative] || FAR_PART_NAMES[largest.name] || largest.name || largest.nameNative;
        const nuk = `${uk}~${farCount}`;
        for (const p of cluster.ps) { p.uk = nuk; p.farName = nm; }
      }
    }
  }
  return parts.filter((p) => !p.drop);
}

function unitsFromParts(parts, nbParts) {
  const units = new Map();
  for (const p of parts) {
    let u = units.get(p.uk);
    if (!u) {
      u = { uk: p.uk, parts: [], area: 0, adm0: p.props.adm0, ctx: p.props.ctx, group: p.props.group, members: new Map(), farName: p.farName, regionVals: new Set() };
      units.set(p.uk, u);
    }
    u.parts.push(p);
    u.area += p.area;
    const nm = p.props.name || p.props.nameNative;
    u.members.set(nm, (u.members.get(nm) || 0) + p.area);
    u.regionVals.add(p.props.region);
    if (p.farName) u.farName = p.farName;
  }
  const alive = new Set(parts.map((p) => p.i));
  const ukOf = new Map(parts.map((p) => [p.i, p.uk]));
  for (const u of units.values()) {
    u.nb = new Map();
    for (const p of u.parts) for (const [j, km] of nbParts[p.i]) {
      if (!alive.has(j)) continue;
      const o = ukOf.get(j);
      if (o === u.uk) continue;
      u.nb.set(o, (u.nb.get(o) || 0) + km);
    }
  }
  return units;
}

function mergeUnit(units, from, into) {
  const a = units.get(from), b = units.get(into);
  for (const p of a.parts) p.uk = into;
  b.parts.push(...a.parts);
  b.area += a.area;
  if (a.adm0 === b.adm0) for (const [n, ar] of a.members) b.members.set(n, (b.members.get(n) || 0) + ar);
  for (const r of a.regionVals) b.regionVals.add(r);
  for (const [o, km] of a.nb) {
    if (o === into) continue;
    b.nb.set(o, (b.nb.get(o) || 0) + km);
    const ou = units.get(o);
    if (ou) { ou.nb.set(into, (ou.nb.get(into) || 0) + km); ou.nb.delete(from); }
  }
  b.nb.delete(from);
  units.delete(from);
}

function mergeSmallUnits(cfg, units) {
  const regional = Boolean(cfg.bbox) || Boolean(cfg.admin1);
  if (regional) {
    // Agrupamento aglomerativo dentro de cada país até atingir o alvo de unidades.
    const byCountry = new Map();
    for (const u of units.values()) if (!u.ctx && u.uk.includes(':')) (byCountry.get(u.adm0) || byCountry.set(u.adm0, []).get(u.adm0)).push(u.uk);
    for (const [adm0, list] of byCountry) {
      const total = list.reduce((s, k) => s + units.get(k).area, 0);
      const max = cfg.countryOverrides?.[adm0]?.max ?? cfg.maxPerCountry;
      const target = cfg.countryOverrides?.[adm0]?.target ?? Math.max(1, Math.min(max, Math.round(total / cfg.unitKm2)));
      const own = new Set(list);
      for (;;) {
        const cur = [...own].filter((k) => units.has(k));
        if (cur.length <= 1) break;
        cur.sort((a, b) => units.get(a).area - units.get(b).area);
        const needCount = cur.length > target;
        let merged = false;
        for (const k of cur) {
          const u = units.get(k);
          if (!needCount && u.area >= cfg.minUnitKm2) break;
          const cands = [...u.nb.entries()].filter(([o]) => own.has(o) && units.has(o));
          if (!cands.length) continue;
          const reg = [...u.regionVals][0];
          cands.sort((x, y) => {
            const ux = units.get(x[0]), uy = units.get(y[0]);
            const rx = reg && ux.regionVals.has(reg) ? 0 : 1, ry = reg && uy.regionVals.has(reg) ? 0 : 1;
            if (rx !== ry) return rx - ry;
            return ux.area - uy.area;
          });
          mergeUnit(units, k, cands[0][0]);
          own.delete(k);
          merged = true;
          break;
        }
        if (!merged) break;
      }
    }
  }
  // Micro-Estados e unidades minúsculas: absorvidos pelo vizinho de maior fronteira.
  for (;;) {
    let changed = false;
    const small = [...units.values()].filter((u) => u.area < cfg.minTerritoryKm2).sort((a, b) => a.area - b.area);
    for (const u of small) {
      if (!units.has(u.uk)) continue;
      const cands = [...u.nb.entries()].filter(([o]) => units.has(o) && units.get(o).ctx === u.ctx);
      if (cands.length) {
        cands.sort((a, b) => {
          const sa = units.get(a[0]).adm0 === u.adm0 ? 1 : 0, sb = units.get(b[0]).adm0 === u.adm0 ? 1 : 0;
          return sb - sa || b[1] - a[1];
        });
        mergeUnit(units, u.uk, cands[0][0]);
      } else {
        for (const p of u.parts) p.drop = true;
        for (const o of u.nb.keys()) units.get(o)?.nb.delete(u.uk);
        units.delete(u.uk);
      }
      changed = true;
    }
    if (!changed) break;
  }
}

const GENERIC_NAME = /^(central|centro|centro-oeste|centro-sul|norte|sul|leste|oeste|nordeste|noroeste|sudeste|sudoeste|oriental|ocidental|setentrional|meridional|capital|costa|litoral|interior)$/i;

function tidyName(n) {
  let s = (n || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (NAME_TRANSLATIONS[s]) s = NAME_TRANSLATIONS[s];
  return s;
}

function unitName(u, data, unitsInCountry, countryArea) {
  const country = data.countries.get(u.adm0);
  const cname = country?.name || u.adm0;
  const isRegionUnit = u.uk.includes(':R-');
  if (u.farName) return tidyName(u.farName);
  const groups = WORLD_GROUPS[u.adm0];
  if (u.group && groups && !u.uk.includes(':')) return groups.find((g) => g.id === u.group)?.name || cname;
  if (!u.uk.includes(':')) return cname;
  const members = [...u.members.entries()].filter(([n]) => n).sort((a, b) => b[1] - a[1]).map(([n]) => tidyName(n));
  const uniq = [...new Set(members)];
  if (unitsInCountry <= 1) {
    const largestNative = u.parts.slice().sort((a, b) => b.area - a.area)[0]?.props.nameNative;
    return FAR_PART_NAMES[largestNative] || (REGION_UNITS[u.adm0] && uniq.length === 1 && u.uk.includes(':R-') && u.adm0 === 'FRA' ? uniq[0] : cname);
  }
  // a parte continental que domina o país (o resto são ilhas/exclaves) leva o nome do país
  if (!isRegionUnit && countryArea && u.area >= 0.6 * countryArea) return cname;
  if (uniq.length <= 1) return uniq[0] || cname;
  if (uniq.length === 2 && uniq[0].length + uniq[1].length <= 26 && !/ e /.test(uniq[0] + uniq[1])) return `${uniq[0]} e ${uniq[1]}`;
  return uniq[0];
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function chainArcs(arcList) {
  // arcList: arrays de pontos; junta pelas pontas
  const chains = arcList.map((a) => a.slice());
  let merged = true;
  const same = (p, q) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < chains.length; i++) {
      for (let j = 0; j < chains.length; j++) {
        if (i === j) continue;
        const a = chains[i], b = chains[j];
        if (same(a[a.length - 1], b[0])) { chains[i] = a.concat(b.slice(1)); }
        else if (same(a[a.length - 1], b[b.length - 1])) { chains[i] = a.concat(b.slice(0, -1).reverse()); }
        else if (same(a[0], b[b.length - 1])) { chains[i] = b.concat(a.slice(1)); }
        else if (same(a[0], b[0])) { chains[i] = b.slice().reverse().concat(a.slice(1)); }
        else continue;
        chains.splice(j, 1);
        merged = true;
        break outer;
      }
    }
  }
  return chains;
}

function splitLine(pts, n) {
  // divide polilinha lon/lat em n trechos de mesmo comprimento
  const segL = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) { const d = haversine(pts[i - 1], pts[i]); segL.push(d); total += d; }
  const out = [];
  let i = 1, acc = 0, cur = [pts[0]];
  for (let k = 1; k <= n; k++) {
    const target = (total * k) / n;
    while (i < pts.length && acc + segL[i - 1] < target - 1e-9) { acc += segL[i - 1]; cur.push(pts[i]); i++; }
    if (k === n) { while (i < pts.length) { cur.push(pts[i]); i++; } out.push(cur); break; }
    const t = segL[i - 1] ? (target - acc) / segL[i - 1] : 0;
    const a = pts[i - 1], b = pts[i];
    const mid = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    cur.push(mid);
    out.push(cur);
    cur = [mid];
  }
  return out.map((p) => ({ pts: p, km: lineLengthKm(p) }));
}

function makeProjection(cfg, territoriesFc) {
  if (cfg.projection.type === 'equalEarth') {
    const pts = [];
    for (let lat = -60; lat <= 90; lat += 1) { pts.push([-179.999, lat]); pts.push([179.999, lat]); }
    for (let lon = -180; lon <= 180; lon += 2) { pts.push([lon, 90]); pts.push([lon, -60]); }
    const proj = geoEqualEarth().fitWidth(cfg.width, { type: 'MultiPoint', coordinates: pts });
    const outline = [];
    for (let lat = -60; lat <= 90; lat += 1) outline.push([-179.999, lat]);
    for (let lon = -179.999; lon <= 179.999; lon += 2) outline.push([lon, 90]);
    for (let lat = 90; lat >= -60; lat -= 1) outline.push([179.999, lat]);
    for (let lon = 179.999; lon >= -179.999; lon -= 2) outline.push([lon, -60]);
    return { proj, outline };
  }
  const [x0, y0, x1, y1] = cfg.bbox;
  const dy = y1 - y0;
  const proj = geoConicEqualArea()
    .parallels([y0 + dy / 6, y1 - dy / 6])
    .rotate([-(x0 + x1) / 2, 0]);
  const pts = [];
  const outline = [];
  for (let x = x0; x <= x1; x += 0.5) outline.push([x, y0]);
  for (let y = y0; y <= y1; y += 0.5) outline.push([x1, y]);
  for (let x = x1; x >= x0; x -= 0.5) outline.push([x, y1]);
  for (let y = y1; y >= y0; y -= 0.5) outline.push([x0, y]);
  pts.push(...outline);
  proj.fitWidth(cfg.width, { type: 'MultiPoint', coordinates: pts });
  void territoriesFc;
  return { proj, outline };
}

async function buildMap(cfg, data) {
  const t0 = Date.now();
  log(`== ${cfg.id}`);
  const regional = Boolean(cfg.bbox);
  const feats = selectFeatures(cfg, data);
  log(`  subdivisões selecionadas: ${feats.length}`);

  const cmd1 = [
    '-i in.json',
    regional ? `-clip bbox=${cfg.bbox.join(',')}` : '',
    `-simplify interval=${cfg.simplifyM} keep-shapes`,
    '-clean',
    '-explode',
    '-o out.json format=geojson precision=0.0001',
  ].filter(Boolean).join(' ');
  const partsFc = await ms(cmd1, { type: 'FeatureCollection', features: feats });
  partsFc.features = partsFc.features.filter((f) => f.geometry && f.geometry.type === 'Polygon');
  log(`  partes após simplificação: ${partsFc.features.length}`);

  const { nb: nbParts } = adjacencyFromTopo(partsFc);
  let parts = buildParts(cfg, partsFc);
  parts = cleanupParts(cfg, parts, nbParts);
  const units = unitsFromParts(parts, nbParts);
  mergeSmallUnits(cfg, units);
  parts = parts.filter((p) => !p.drop && units.has(p.uk));
  log(`  unidades finais: ${units.size} (${[...units.values()].filter((u) => !u.ctx).length} jogáveis)`);

  // dissolve final
  const dissolveIn = {
    type: 'FeatureCollection',
    features: parts.map((p) => ({ type: 'Feature', properties: { uk: p.uk }, geometry: { type: 'Polygon', coordinates: p.rings } })),
  };
  const terrFc = await ms('-i in.json -dissolve2 uk -clean -o out.json format=geojson precision=0.0001', dissolveIn);
  terrFc.features = terrFc.features.filter((f) => f.geometry);

  // ordena: jogáveis primeiro, por país e nome, para IDs estáveis
  const perCountry = new Map();
  const areaCountry = new Map();
  for (const u of units.values()) if (!u.ctx) {
    perCountry.set(u.adm0, (perCountry.get(u.adm0) || 0) + 1);
    areaCountry.set(u.adm0, (areaCountry.get(u.adm0) || 0) + u.area);
  }
  const tlist = terrFc.features.map((f) => {
    const u = units.get(f.properties.uk);
    return { f, u, name: u ? ptBR(unitName(u, data, perCountry.get(u.adm0) || 1, cfg.keepUnitNames ? 0 : areaCountry.get(u.adm0))) : '' };
  }).filter((x) => x.u);
  // nomes genéricos ("Central", "Norte") ganham o país; repetidos no mesmo
  // país ganham numeral romano por área; repetidos entre países ganham o país.
  const cn = (x) => data.countries.get(x.u.adm0)?.name || x.u.adm0;
  for (const x of tlist) if (!x.u.ctx && GENERIC_NAME.test(x.name)) x.name = `${x.name} (${cn(x)})`;
  const sameCountry = new Map();
  for (const x of tlist) if (!x.u.ctx) { const k = `${x.u.adm0}|${x.name}`; (sameCountry.get(k) || sameCountry.set(k, []).get(k)).push(x); }
  for (const list of sameCountry.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => b.u.area - a.u.area).forEach((x, k) => { x.name = `${x.name} ${ROMAN[k] || k + 1}`; });
  }
  const nameCount = new Map();
  for (const x of tlist) if (!x.u.ctx) nameCount.set(x.name, (nameCount.get(x.name) || 0) + 1);
  for (const x of tlist) if (!x.u.ctx && nameCount.get(x.name) > 1) x.name = `${x.name} (${cn(x)})`;
  tlist.sort((a, b) => (a.u.ctx - b.u.ctx) || a.u.adm0.localeCompare(b.u.adm0) || a.name.localeCompare(b.name, 'pt'));
  const fc = { type: 'FeatureCollection', features: tlist.map((x) => x.f) };

  const { topo } = adjacencyFromTopo(fc);
  const { proj, outline } = makeProjection(cfg, fc);
  const P = (c) => { const p = proj(c); return [Math.round(p[0]), Math.round(p[1])]; };

  // população: cidades do Natural Earth como peso dentro de cada país
  const polysOf = tlist.map((x) => geomPolygons(x.f.geometry));
  const bbOf = polysOf.map((ps) => bboxOfRings(ps.flatMap((r) => r)));
  const cityW = new Float64Array(tlist.length);
  for (const c of data.cities) {
    for (let i = 0; i < tlist.length; i++) {
      const b = bbOf[i];
      if (c.c[0] < b[0] || c.c[0] > b[2] || c.c[1] < b[1] || c.c[1] > b[3]) continue;
      if (polysOf[i].some((rings) => pointInRings(c.c, rings))) { cityW[i] += c.pop; break; }
    }
  }
  const areaOf = polysOf.map((ps) => ps.reduce((s, r) => s + polygonAreaKm2(r), 0));

  // territórios
  const idsUsed = new Set();
  const territories = tlist.map((x, i) => {
    const u = x.u;
    const country = data.countries.get(u.adm0) || { name: u.adm0, pop: 0, gdp: 0, income: 4, continent: 'Unknown' };
    let id;
    if (u.ctx) id = `ctx-${u.adm0}`;
    else if (!u.uk.includes(':')) id = u.uk.replace('~', '-F');
    else {
      const largest = u.parts.slice().sort((a, b) => b.area - a.area)[0].props.code || '';
      const suffix = largest.split('-').pop().replace(/[^A-Za-z0-9]/g, '') || String(i);
      id = `${u.adm0}-${suffix}`;
    }
    while (idsUsed.has(id)) id += 'x';
    idsUsed.add(id);
    return { i, u, id, name: x.name, country, area: areaOf[i] };
  });

  // população por território
  const byCountry = new Map();
  territories.forEach((t) => { if (!t.u.ctx) (byCountry.get(t.u.adm0) || byCountry.set(t.u.adm0, []).get(t.u.adm0)).push(t); });
  for (const [adm0, list] of byCountry) {
    const country = data.countries.get(adm0);
    const cpop = country?.pop || 1e5;
    const groups = WORLD_GROUPS[adm0];
    const totalArea = list.reduce((s, t) => s + t.area, 0);
    const useGroups = groups && list.every((t) => !t.u.uk.includes(':'));
    if (useGroups) {
      for (const t of list) {
        const g = groups.find((gg) => gg.id === t.u.group);
        if (t.u.farName || t.u.uk.includes('~')) t.popM = (cpop * Math.min(0.04, (t.area / totalArea) * 0.12)) / 1e6;
        else t.popM = (cpop * (g?.pop ?? t.area / totalArea)) / 1e6;
      }
    } else {
      const wsum = list.reduce((s, t) => s + cityW[t.i] + t.area * 2, 0);
      for (const t of list) t.popM = (cpop * ((cityW[t.i] + t.area * 2) / wsum)) / 1e6;
    }
  }

  // costas e fronteiras
  const onClipEdge = (pt) => regional && (Math.abs(pt[0] - cfg.bbox[0]) < 2e-3 || Math.abs(pt[0] - cfg.bbox[2]) < 2e-3 || Math.abs(pt[1] - cfg.bbox[1]) < 2e-3 || Math.abs(pt[1] - cfg.bbox[3]) < 2e-3);
  const coastPts = territories.map(() => []);
  const coastKm = new Float64Array(territories.length);
  const pairArcs = new Map();
  topo.users.forEach((u, ai) => {
    const uniq = [...new Set(u)];
    const arc = topo.arcs[ai];
    if (uniq.length === 1) {
      const ti = uniq[0];
      for (let k = 1; k < arc.length; k++) {
        if (onClipEdge(arc[k - 1]) && onClipEdge(arc[k])) continue;
        coastKm[ti] += haversine(arc[k - 1], arc[k]);
        coastPts[ti].push(arc[k]);
      }
    } else if (uniq.length === 2) {
      const [a, b] = uniq.sort((x, y) => x - y);
      const k = `${a}|${b}`;
      (pairArcs.get(k) || pairArcs.set(k, []).get(k)).push(arc);
    }
  });

  const borders = [];
  let sectorSeq = 0;
  for (const [k, arcs] of pairArcs) {
    const [a, b] = k.split('|').map(Number);
    const ta = territories[a], tb = territories[b];
    const playable = !ta.u.ctx && !tb.u.ctx;
    const chains = chainArcs(arcs).map((c) => ({ pts: c, km: lineLengthKm(c) }));
    const totalKm = chains.reduce((s, c) => s + c.km, 0);
    if (!playable) continue;
    if (totalKm < 1) continue;
    const nTotal = Math.max(1, Math.min(5, Math.round(totalKm / cfg.sectorKm)));
    const useful = chains.filter((c) => c.km >= Math.max(totalKm * 0.12, Math.min(cfg.sectorKm / 4, totalKm)));
    const base = useful.length ? useful : [chains.sort((x, y) => y.km - x.km)[0]];
    const usefulKm = base.reduce((s, c) => s + c.km, 0);
    // distribui setores proporcionalmente ao comprimento das cadeias
    let alloc = base.map((c) => Math.max(1, Math.floor((nTotal * c.km) / usefulKm)));
    while (alloc.reduce((s, x) => s + x, 0) > Math.max(nTotal, base.length)) {
      const j = alloc.indexOf(Math.max(...alloc)); alloc[j]--;
    }
    const sectors = [];
    base.forEach((c, ci) => {
      for (const piece of splitLine(c.pts, alloc[ci])) {
        const mid = piece.pts[Math.floor(piece.pts.length / 2)];
        const sid = `s${++sectorSeq}`;
        sectors.push({
          id: sid,
          km: Math.round(piece.km),
          terrain: data.terrainAt ? data.terrainAt(mid) : terrainAt(data, mid, `${ta.id}|${tb.id}|${sid}`),
          pts: piece.pts.map(P).flat(),
        });
      }
    });
    borders.push({ a, b, km: Math.round(totalKm), sectors });
  }

  // travessias marítimas
  const landAdj = new Set(borders.map((b) => `${b.a}|${b.b}`));
  const coastal = territories.map((t, i) => !t.u.ctx && coastKm[i] > 15);
  const coastSample = coastPts.map((pts) => sample(pts, 260));
  const coastBB = coastPts.map((pts) => (pts.length ? bboxOfRings([pts]) : null));
  const projected = territories.map((t) => polysOf[t.i].map((rings) => rings.map((r) => r.map((c) => proj(c)))));
  const projBB = projected.map((ps) => bboxOfRings(ps.flatMap((r) => r)));
  // grade de caixas: no Mundo XL são milhares de territórios por ponto testado
  const GN = 96;
  const gW = cfg.width / GN;
  const grid = new Map();
  projBB.forEach((b, i) => {
    for (let gx = Math.floor(b[0] / gW); gx <= Math.floor(b[2] / gW); gx++) {
      for (let gy = Math.floor(b[1] / gW); gy <= Math.floor(b[3] / gW); gy++) {
        const k = gx * 4096 + gy;
        (grid.get(k) || grid.set(k, []).get(k)).push(i);
      }
    }
  });
  const landAtProjected = (pt, ignore) => {
    const cell = grid.get(Math.floor(pt[0] / gW) * 4096 + Math.floor(pt[1] / gW));
    if (!cell) return false;
    for (const i of cell) {
      if (ignore.has(i)) continue;
      const b = projBB[i];
      if (pt[0] < b[0] || pt[0] > b[2] || pt[1] < b[1] || pt[1] > b[3]) continue;
      if (projected[i].some((rings) => pointInRings(pt, rings))) return true;
    }
    return false;
  };
  const candidates = [];
  for (let a = 0; a < territories.length; a++) {
    if (!coastal[a]) continue;
    for (let b = a + 1; b < territories.length; b++) {
      if (!coastal[b] || landAdj.has(`${a}|${b}`)) continue;
      if (bboxGapKm(coastBB[a], coastBB[b]) > cfg.seaMaxKm) continue;
      const { d, pair } = minVertexDistance(coastSample[a], coastSample[b]);
      if (d > cfg.seaMaxKm || !pair) continue;
      candidates.push({ a, b, d, pair });
    }
  }
  const seaOk = (c) => {
    const pa = proj(c.pair[0]), pb = proj(c.pair[1]);
    if (Math.abs(pa[0] - pb[0]) > cfg.width / 2) return true; // atravessa a borda do mapa
    for (let s = 1; s < 20; s++) {
      const t = s / 20;
      const pt = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t];
      const ignore = new Set();
      if (t < 0.12) ignore.add(c.a);
      if (t > 0.88) ignore.add(c.b);
      if (landAtProjected(pt, ignore)) return false;
    }
    return true;
  };
  candidates.sort((x, y) => x.d - y.d);
  const seaCount = new Map();
  const seaLinks = [];
  for (const c of candidates) {
    const ca = seaCount.get(c.a) || 0, cb = seaCount.get(c.b) || 0;
    if ((ca >= cfg.maxSeaLinks || cb >= cfg.maxSeaLinks) && c.d > cfg.straitKm) continue;
    if (!seaOk(c)) continue;
    seaLinks.push(c);
    seaCount.set(c.a, ca + 1);
    seaCount.set(c.b, cb + 1);
  }

  // garante que todo território jogável seja alcançável
  const playIdx = territories.filter((t) => !t.u.ctx).map((t) => t.i);
  for (let guard = 0; guard < 200; guard++) {
    const uf = new UnionFind(territories.length);
    for (const b of borders) uf.union(b.a, b.b);
    for (const s of seaLinks) uf.union(s.a, s.b);
    const comps = new Map();
    for (const i of playIdx) { const r = uf.find(i); (comps.get(r) || comps.set(r, []).get(r)).push(i); }
    if (comps.size <= 1) break;
    const sorted = [...comps.values()].sort((x, y) => y.length - x.length);
    const small = sorted[sorted.length - 1];
    const rest = new Set(playIdx.filter((i) => !small.includes(i)));
    let best = null;
    for (const a of small) {
      if (!coastPts[a].length) continue;
      for (const b of rest) {
        if (!coastPts[b].length) continue;
        const { d, pair } = minVertexDistance(sample(coastPts[a], 120), sample(coastPts[b], 120));
        if (!best || d < best.d) best = { a: Math.min(a, b), b: Math.max(a, b), d, pair: a < b ? pair : [pair[1], pair[0]] };
      }
    }
    if (!best) break;
    seaLinks.push(best);
  }

  // rótulos
  const labelOf = (polys) => {
    let best = null;
    for (const rings of polys) {
      const pr = rings.map((r) => r.map((c) => proj(c)));
      const pl = polylabel(pr, 2);
      if (!best || pl.distance > best.distance) best = pl;
    }
    return best ? [Math.round(best[0]), Math.round(best[1]), Math.round(best.distance)] : [0, 0, 0];
  };

  const out = {
    id: cfg.id,
    name: cfg.name,
    blurb: cfg.blurb,
    source: cfg.source || 'Natural Earth (domínio público)',
    width: cfg.width,
    height: 0,
    victoryShare: cfg.victoryShare,
    outline: outline.map(P).flat(),
    territories: territories.map((t, i) => {
      const polys = polysOf[t.i];
      const rings = polys.flatMap((r) => r).map((ring) => {
        const flat = [];
        let px = null, py = null;
        for (const c of ring) {
          const [x, y] = P(c);
          if (x === px && y === py) continue;
          flat.push(x, y); px = x; py = y;
        }
        return flat;
      }).filter((r) => r.length >= 6);
      const pp = polys.flatMap((r) => r).flatMap((ring) => ring.map((c) => P(c)));
      const bb = bboxOfRings([pp]);
      const c = t.country;
      return {
        id: t.id,
        name: t.name,
        country: c.name,
        iso: t.u.adm0,
        continent: CONTINENT_PT[c.continent] || c.continent,
        playable: !t.u.ctx,
        area: Math.round(t.area),
        popM: t.u.ctx ? 0 : Math.round((t.popM || 0.05) * 1000) / 1000,
        gdppc: c.pop ? Math.round((c.gdp * 1e6) / c.pop) : 2000,
        income: c.income,
        coastal: coastal[i],
        label: t.u.ctx ? [0, 0, 0] : labelOf(polys),
        bbox: bb,
        rings,
      };
    }),
    borders: borders.map((b) => ({ a: b.a, b: b.b, km: b.km, sectors: b.sectors })),
    seaLinks: seaLinks.map((s) => ({
      a: s.a,
      b: s.b,
      km: Math.round(s.d),
      kind: s.d <= cfg.straitKm ? 'estreito' : 'travessia',
      pts: [...P(s.pair[0]), ...P(s.pair[1])],
    })),
    countries: [],
  };

  // rótulos de país (países com mais de um território)
  const multi = [...byCountry.entries()].filter(([, l]) => l.length > 1);
  if (multi.length) {
    const cfc = { type: 'FeatureCollection', features: tlist.map((x) => ({ type: 'Feature', properties: { c: x.u.ctx ? `ctx:${x.u.adm0}` : x.u.adm0 }, geometry: x.f.geometry })) };
    const dis = await ms('-i in.json -dissolve2 c -o out.json format=geojson precision=0.0001', cfc);
    for (const [adm0, list] of multi) {
      const f = dis.features.find((x) => x.properties.c === adm0);
      if (!f) continue;
      out.countries.push({ iso: adm0, name: data.countries.get(adm0)?.name || adm0, label: labelOf(geomPolygons(f.geometry)), territories: list.map((t) => t.i) });
    }
  }

  const ob = bboxOfRings([chunk(out.outline)]);
  out.height = Math.ceil(ob[3]);
  out.width = Math.ceil(Math.max(ob[2], cfg.width));

  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${cfg.id}.json`);
  fs.writeFileSync(file, JSON.stringify(out));
  const kb = Math.round(fs.statSync(file).size / 1024);
  const nPlay = out.territories.filter((t) => t.playable).length;
  const nSect = out.borders.reduce((s, b) => s + b.sectors.length, 0);
  log(`  ${nPlay} territórios jogáveis, ${out.borders.length} fronteiras, ${nSect} setores, ${out.seaLinks.length} travessias — ${kb} KB (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  return out;
}

function chunk(flat) { const o = []; for (let i = 0; i < flat.length; i += 2) o.push([flat[i], flat[i + 1]]); return o; }

async function main() {
  const only = args.only ? String(args.only).split(',') : null;
  const want = (id) => !only || only.includes(id);
  const indexFile = path.join(OUT, 'index.json');
  const index = new Map();
  if (only && fs.existsSync(indexFile)) for (const e of JSON.parse(fs.readFileSync(indexFile, 'utf8'))) index.set(e.id, e);
  const entry = (m, cfg) => ({
    id: m.id,
    name: m.name,
    blurb: m.blurb,
    kind: cfg.kind || 'real',
    territories: m.territories.filter((t) => t.playable).length,
    victoryShare: m.victoryShare,
    ...(cfg.big ? { big: true } : {}),
  });
  const wantReal = MAP_CONFIGS.filter((c) => want(c.id));
  if (wantReal.length) {
    const data = loadData();
    for (const cfg of wantReal) index.set(cfg.id, entry(await buildMap(cfg, data), cfg));
  }
  for (const spec of FICTIONAL_SPECS) {
    if (!want(spec.cfg.id)) continue;
    const { cfg, data } = await fictionalSource(spec, { ms, topology });
    index.set(cfg.id, entry(await buildMap(cfg, data), cfg));
  }
  const list = [...index.values()].sort((a, b) => MAP_ORDER.indexOf(a.id) - MAP_ORDER.indexOf(b.id));
  fs.writeFileSync(indexFile, JSON.stringify(list, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
