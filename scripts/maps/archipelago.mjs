// Mapas fictícios ("Arquipélago", "Mar Interior", "Pangeia"): terras geradas
// a partir de uma semente fixa.
//
// Em vez de um formato próprio, o gerador produz subdivisões no mesmo formato
// das do Natural Earth (GeoJSON em lon/lat, numa faixa perto do equador) e o
// mapa passa pelo mesmo pipeline dos mapas reais (fronteiras, setores,
// travessias, rótulos). Assim as regras de jogo não precisam distinguir
// mapas reais de mapas gerados.
//
// Etapas:
//  1. grade de altitude: manchas elípticas (ilhas) + ruído fractal com distorção
//  2. componentes conexos de terra = ilhas; ilhotas vão para a ilha mais próxima;
//     massas grandes podem ser divididas em reinos (os "países" do mapa)
//  3. cada ilha ou reino é dividido em províncias: sementes espalhadas, relaxamento de
//     Lloyd e crescimento por custo (serras custam mais, então as fronteiras
//     tendem a correr pelas cristas)
//  4. poligonização exata na grade, topologia compartilhada, suavização de
//     Chaikin por arco (os dois lados de uma fronteira recebem a mesma curva)

const STEPS8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

const PREFIX = {
  costa: ['Porto', 'Cabo', 'Baía', 'Ponta', 'Costa', 'Barra', 'Enseada', 'Praia'],
  serra: ['Serra', 'Monte', 'Alto', 'Pico', 'Penha', 'Rocha'],
  interior: ['Vale', 'Campos', 'Lago', 'Planalto', 'Vila', 'Torre', 'Arco', 'Prado'],
};
// [nome, gênero]
const ROOTS = [
  ['Corvo', 'o'], ['Cedro', 'o'], ['Louro', 'o'], ['Falcão', 'o'], ['Lobo', 'o'], ['Sal', 'o'], ['Vento', 'o'],
  ['Musgo', 'o'], ['Junco', 'o'], ['Ferro', 'o'], ['Seixo', 'o'], ['Quartzo', 'o'], ['Mármore', 'o'], ['Basalto', 'o'],
  ['Farol', 'o'], ['Remo', 'o'], ['Sino', 'o'], ['Trigo', 'o'], ['Cobre', 'o'], ['Ocaso', 'o'], ['Estio', 'o'],
  ['Mirante', 'o'], ['Coral', 'o'], ['Lume', 'o'], ['Bruma', 'a'], ['Garça', 'a'], ['Raposa', 'a'], ['Tessela', 'a'],
  ['Pedra', 'a'], ['Areia', 'a'], ['Névoa', 'a'], ['Aurora', 'a'], ['Âncora', 'a'], ['Vela', 'a'], ['Rosa', 'a'],
  ['Oliva', 'a'], ['Prata', 'a'], ['Coroa', 'a'], ['Lira', 'a'], ['Orla', 'a'], ['Salina', 'a'], ['Cigarra', 'a'],
  ['Figueira', 'a'], ['Colmeia', 'a'], ['Ametista', 'a'], ['Gruta', 'a'], ['Cascata', 'a'], ['Torre Velha', 'a'],
  ['Carvalho', 'o'], ['Pinheiro', 'o'], ['Rochedo', 'o'], ['Penedo', 'o'], ['Moinho', 'o'], ['Celeiro', 'o'], ['Castelo', 'o'],
  ['Mosteiro', 'o'], ['Aqueduto', 'o'], ['Fórum', 'o'], ['Anfiteatro', 'o'], ['Mosaico', 'o'], ['Ônix', 'o'], ['Jaspe', 'o'],
  ['Granito', 'o'], ['Cinábrio', 'o'], ['Açafrão', 'o'], ['Alecrim', 'o'], ['Tomilho', 'o'], ['Cipreste', 'o'], ['Rouxinol', 'o'],
  ['Pelicano', 'o'], ['Golfinho', 'o'], ['Atum', 'o'], ['Cardume', 'o'], ['Recife', 'o'], ['Istmo', 'o'], ['Delta', 'o'],
  ['Murta', 'a'], ['Videira', 'a'], ['Amendoeira', 'a'], ['Romã', 'a'], ['Lebre', 'a'], ['Águia', 'a'], ['Coruja', 'a'],
  ['Cegonha', 'a'], ['Gaivota', 'a'], ['Baleia', 'a'], ['Concha', 'a'], ['Ânfora', 'a'], ['Coluna', 'a'], ['Muralha', 'a'],
  ['Fonte', 'a'], ['Ponte', 'a'], ['Calçada', 'a'], ['Estrela', 'a'], ['Lua', 'a'], ['Chama', 'a'], ['Brasa', 'a'],
];

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(rand) {
  const vals = new Float32Array(256);
  const perm = new Uint16Array(512);
  for (let i = 0; i < 256; i++) { vals[i] = rand(); perm[i] = i; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const lat = (x, y) => vals[perm[(perm[x & 255] + (y & 255)) & 511] & 255];
  const sm = (t) => t * t * (3 - 2 * t);
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = sm(x - xi), v = sm(y - yi);
    const a = lat(xi, yi), b = lat(xi + 1, yi), c = lat(xi, yi + 1), d = lat(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  // cada oitava é girada num ângulo diferente: o ruído de valor puro tem
  // artefatos alinhados aos eixos (costas retas, ilhas "quadradas")
  const rot = Array.from({ length: 8 }, (_, o) => { const a = 0.6 + o * 1.13 + rand() * 0.4; return [Math.cos(a), Math.sin(a)]; });
  return (x, y, oct = 5) => {
    let s = 0, amp = 1, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) {
      const [c, sn] = rot[o];
      const rx = (x * c - y * sn) * f + o * 17.3, ry = (x * sn + y * c) * f - o * 9.1;
      s += amp * noise(rx, ry); norm += amp; amp *= 0.5; f *= 2;
    }
    return s / norm;
  };
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const topK = k[0], topV = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mk = lk;
        if (l < k.length && k[l] < mk) { m = l; mk = k[l]; }
        if (r < k.length && k[r] < mk) m = r;
        if (m === i) break;
        k[i] = k[m]; v[i] = v[m]; i = m;
      }
      k[i] = lk; v[i] = lv;
    }
    return [topK, topV];
  }
}

function chaikin(pts, closed, iterations) {
  let p = pts;
  for (let it = 0; it < iterations; it++) {
    const out = [];
    const n = p.length;
    if (closed) {
      for (let i = 0; i < n - 1; i++) {
        const a = p[i], b = p[i + 1];
        out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      out.push(out[0]);
    } else {
      out.push(p[0]);
      for (let i = 0; i < n - 1; i++) {
        const a = p[i], b = p[i + 1];
        if (i > 0) out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
        if (i < n - 2) out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      out.push(p[n - 1]);
    }
    p = out;
  }
  return p;
}

const REALM_NAMES = ['Aurélia', 'Cinábria', 'Ferrúgia', 'Marmória', 'Nacarina', 'Ocrásia', 'Pirítia', 'Quartênia', 'Rubélia', 'Siênia', 'Turquésia', 'Vermília', 'Malaquia', 'Zircônia'];

const baseCfg = {
  projection: { type: 'conic' },
  width: 9000,
  simplifyM: 1200,
  tinyIslandKm2: 500,
  clusterKm: 70,
  minFarKm2: 6000,
  minTerritoryKm2: 1500,
  unitKm2: 1,
  minUnitKm2: 2500,
  maxPerCountry: 999,
  sectorKm: 200,
  seaMaxKm: 380,
  straitKm: 100,
  maxSeaLinks: 5,
  keepUnitNames: true,
  kind: 'fictional',
  playable: () => true,
};

// Ilhas espalhadas: manchas elípticas com lóbulos, sem sobreposição.
function scatteredIslands(rand, GW, GH) {
  const sizes = [92, 84, 60, 56, 50, 34, 30, 26, 22];
  const blobs = [];
  const centers = [];
  for (const r of sizes) {
    let placed = null;
    for (let tries = 0; tries < 4000 && !placed; tries++) {
      const cx = 30 + rand() * (GW - 60), cy = 28 + rand() * (GH - 56);
      const ok = centers.every((c) => Math.hypot(c.x - cx, c.y - cy) > (c.r + r) * 0.9 + 14);
      const margin = r * 0.8 + 20;
      if (ok && cx > margin + 10 && cx < GW - margin - 10 && cy > margin + 10 && cy < GH - margin - 10) placed = { x: cx, y: cy, r };
    }
    if (!placed) continue;
    centers.push(placed);
    const theta = rand() * Math.PI;
    const aspect = 1 + rand() * 0.9;
    blobs.push({ x: placed.x, y: placed.y, r: r * 0.62, theta, aspect });
    const lobes = r > 40 ? 2 : r > 28 ? 1 : 0;
    for (let l = 0; l < lobes; l++) {
      const a = theta + (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 1.2;
      const d = r * (0.35 + rand() * 0.3);
      blobs.push({ x: placed.x + Math.cos(a) * d, y: placed.y + Math.sin(a) * d, r: r * (0.32 + rand() * 0.18), theta: a, aspect: 1.2 + rand() * 0.8 });
    }
  }
  return blobs;
}

// Um anel de terra em volta de um mar fechado, com uma ilha no centro e
// canais que ligam o mar interior ao oceano.
function innerSea(rand, GW, GH) {
  const cx = GW / 2, cy = GH / 2;
  const blobs = [{ kind: 'ring', x: cx, y: cy, r: GH * 0.36, w: GH * 0.17, aspect: 1.55, theta: 0 }];
  blobs.push({ x: cx + 6, y: cy - 4, r: GH * 0.075, theta: 0.4, aspect: 1.5 });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + rand() * 0.6;
    const d = GH * 0.42;
    blobs.push({ x: cx + Math.cos(a) * d * 1.55, y: cy + Math.sin(a) * d, r: GH * (0.07 + rand() * 0.05), theta: a, aspect: 1.3 + rand() * 0.8 });
  }
  // canais: cortes estreitos no anel
  for (const a of [0.35, 2.6, 4.4]) {
    blobs.push({ kind: 'cut', x: cx + Math.cos(a) * GH * 0.36 * 1.55, y: cy + Math.sin(a) * GH * 0.36, r: GH * 0.045, theta: a + Math.PI / 2, aspect: 2.6 });
  }
  return blobs;
}

// Um supercontinente: núcleo largo, braços e penínsulas, poucas ilhas.
function pangaea(rand, GW, GH) {
  const cx = GW / 2, cy = GH / 2;
  const blobs = [{ x: cx, y: cy, r: GH * 0.36, theta: 0.25, aspect: 1.9 }];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + rand() * 0.5;
    const d = GH * (0.3 + rand() * 0.08);
    blobs.push({ x: cx + Math.cos(a) * d * 1.7, y: cy + Math.sin(a) * d, r: GH * (0.13 + rand() * 0.07), theta: a + rand(), aspect: 1.2 + rand() * 1.2 });
  }
  for (let k = 0; k < 3; k++) {
    const a = rand() * Math.PI * 2;
    blobs.push({ x: cx + Math.cos(a) * GW * 0.42, y: cy + Math.sin(a) * GH * 0.4, r: GH * (0.05 + rand() * 0.03), theta: a, aspect: 1.6 });
  }
  // dois lagos grandes no interior
  blobs.push({ kind: 'cut', x: cx - GW * 0.08, y: cy + GH * 0.06, r: GH * 0.05, theta: 0.3, aspect: 1.8 });
  blobs.push({ kind: 'cut', x: cx + GW * 0.12, y: cy - GH * 0.1, r: GH * 0.035, theta: 1.2, aspect: 1.4 });
  return blobs;
}

export const FICTIONAL_SPECS = [
  {
    seed: 'tesselas',
    code: 'ARQ',
    grid: { GW: 480, GH: 330, CELL: 0.05, X0: -12, Y1: 8.25 },
    blobs: scatteredIslands,
    names: ['Pórfira', 'Lazúlia', 'Jaspéria', 'Basáltia', 'Travertina', 'Obsídia', 'Citrina', 'Selenita', 'Ágata', 'Calcita', 'Ametrina', 'Ônix'],
    provinceCells: 540,
    cfg: { ...baseCfg, id: 'archipelago', name: 'Arquipélago', blurb: 'Ilhas fictícias ligadas por estreitos e rotas marítimas.', victoryShare: 0.6 },
  },
  {
    seed: 'mare-internum',
    code: 'MAR',
    grid: { GW: 540, GH: 350, CELL: 0.05, X0: -13.5, Y1: 8.75 },
    blobs: innerSea,
    edge: 30,
    realmCells: 5200,
    names: REALM_NAMES,
    provinceCells: 560,
    cfg: { ...baseCfg, id: 'inner-sea', name: 'Mar Interior', blurb: 'Reinos fictícios em volta de um mar fechado, ligados por três canais.', seaMaxKm: 330, victoryShare: 0.55 },
  },
  {
    seed: 'pangeia',
    code: 'PAN',
    grid: { GW: 600, GH: 380, CELL: 0.05, X0: -15, Y1: 9.5 },
    blobs: pangaea,
    edge: 30,
    realmCells: 7000,
    names: REALM_NAMES.slice().reverse(),
    provinceCells: 680,
    cfg: { ...baseCfg, id: 'pangaea', name: 'Pangeia', blurb: 'Um supercontinente fictício de serras e planaltos, quase sem mar entre os reinos.', victoryShare: 0.5 },
  },
];

// Divide um conjunto de células em n regiões contíguas: sementes pelo ponto
// mais distante, relaxamento de Lloyd e crescimento por custo.
function partition(cells, n, inside, cost, rand, GW) {
  const pts = cells.map((c) => [c % GW, Math.floor(c / GW)]);
  const sampleIdx = [];
  const step = Math.max(1, Math.floor(cells.length / 3000));
  for (let k = 0; k < cells.length; k += step) sampleIdx.push(k);
  const seeds = [pts[sampleIdx[Math.floor(rand() * sampleIdx.length)]]];
  const dmin = sampleIdx.map((k) => Math.hypot(pts[k][0] - seeds[0][0], pts[k][1] - seeds[0][1]));
  while (seeds.length < n) {
    let bi = 0;
    for (let j = 1; j < dmin.length; j++) if (dmin[j] > dmin[bi]) bi = j;
    const sd = pts[sampleIdx[bi]];
    seeds.push(sd);
    for (let j = 0; j < dmin.length; j++) dmin[j] = Math.min(dmin[j], Math.hypot(pts[sampleIdx[j]][0] - sd[0], pts[sampleIdx[j]][1] - sd[1]));
  }
  for (let it = 0; it < 4 && n > 1; it++) {
    const sx = new Float64Array(n), sy = new Float64Array(n), sc = new Float64Array(n);
    for (const p of pts) {
      let bj = 0, bd = Infinity;
      for (let j = 0; j < n; j++) { const d = (p[0] - seeds[j][0]) ** 2 + (p[1] - seeds[j][1]) ** 2; if (d < bd) { bd = d; bj = j; } }
      sx[bj] += p[0]; sy[bj] += p[1]; sc[bj]++;
    }
    for (let j = 0; j < n; j++) {
      if (!sc[j]) continue;
      const cx = sx[j] / sc[j], cy = sy[j] / sc[j];
      let bp = pts[0], bd = Infinity;
      for (const p of pts) { const d = (p[0] - cx) ** 2 + (p[1] - cy) ** 2; if (d < bd) { bd = d; bp = p; } }
      seeds[j] = bp;
    }
  }
  const lab = new Map();
  const dist = new Map();
  const heap = new Heap();
  seeds.forEach((sd, j) => {
    const c = sd[1] * GW + sd[0];
    dist.set(c, 0);
    lab.set(c, j);
    heap.push(0, c);
  });
  while (heap.size) {
    const [d, c] = heap.pop();
    if (d > (dist.get(c) ?? Infinity)) continue;
    const x = c % GW, y = (c - x) / GW;
    for (const [ox, oy, stp] of STEPS8) {
      const nx = x + ox, ny = y + oy;
      const nb = ny * GW + nx;
      if (nx < 0 || ny < 0 || nx >= GW || !inside(nb)) continue;
      const nd = d + stp * cost(c, nb);
      if (nd < (dist.get(nb) ?? Infinity)) { dist.set(nb, nd); lab.set(nb, lab.get(c)); heap.push(nd, nb); }
    }
  }
  const groups = Array.from({ length: n }, () => []);
  for (const c of cells) { const l = lab.get(c); if (l !== undefined) groups[l].push(c); }
  return groups.filter((g) => g.length);
}

// Devolve { cfg, data } no formato que buildMap espera.
export async function fictionalSource(spec, { ms, topology }) {
  const { GW, GH, CELL, X0, Y1 } = spec.grid;
  const rand = mulberry32(hashStr(spec.seed));
  const fbm = makeNoise(rand);
  const ridgeNoise = makeNoise(rand);
  const moistNoise = makeNoise(rand);
  const N = GW * GH;
  const idx = (x, y) => y * GW + x;
  const EDGE = spec.edge ?? 26;
  const cfg = {
    ...spec.cfg,
    source: `Gerado por procedimento (semente "${spec.seed}")`,
    bbox: [X0, Y1 - GH * CELL, X0 + GW * CELL, Y1],
  };

  // ---- 1. terra: manchas (elipses, anéis), cortes e ruído
  const blobs = spec.blobs(rand, GW, GH);
  const h = new Float32Array(N);
  const elev = new Float32Array(N);
  const moist = new Float32Array(N);
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const wx = x + (fbm(x * 0.016, y * 0.016, 4) - 0.5) * 48;
      const wy = y + (fbm(x * 0.016 + 50, y * 0.016 + 50, 4) - 0.5) * 48;
      let best = -1, cut = 0;
      for (const b of blobs) {
        const dx = wx - b.x, dy = wy - b.y;
        const c = Math.cos(-b.theta), sn = Math.sin(-b.theta);
        const rx = dx * c - dy * sn, ry = dx * sn + dy * c;
        const sa = Math.sqrt(b.aspect);
        if (b.kind === 'ring') {
          const d = Math.hypot(rx / sa, ry * sa);
          const v = 1 - Math.abs(d - b.r) / b.w;
          if (v > best) best = v;
          continue;
        }
        const d2 = (rx / (b.r * sa)) ** 2 + (ry / (b.r / sa)) ** 2;
        const v = 1 - Math.sqrt(d2); // queda linear: costa menos "esticada" que 1 - d²
        if (b.kind === 'cut') { if (v > cut) cut = v; continue; }
        if (v > best) best = v;
      }
      const n = (fbm(x * 0.028, y * 0.028, 6) - 0.5) * 1.05 + (fbm(x * 0.075 + 40, y * 0.075 - 40, 4) - 0.5) * 1.5;
      const edge = Math.min(x, y, GW - 1 - x, GH - 1 - y);
      const fall = edge < EDGE ? -(((EDGE - edge) / EDGE) ** 1.5) * 1.4 : 0;
      const v = best + n + fall - cut * 2.2;
      h[idx(x, y)] = v;
      const ridge = 1 - Math.abs(ridgeNoise(x * 0.025, y * 0.025, 4) * 2 - 1);
      elev[idx(x, y)] = Math.max(0, v) * 0.75 + ridge * ridge * 0.55 * Math.min(1, Math.max(0, v) * 3);
      moist[idx(x, y)] = moistNoise(x * 0.02, y * 0.02, 4);
    }
  }
  const LAND = 0.08;
  const land = new Uint8Array(N);
  for (let i = 0; i < N; i++) land[i] = h[i] > LAND ? 1 : 0;

  // ---- 2. componentes conexos
  const comp = new Int32Array(N).fill(-1);
  const comps = [];
  for (let i = 0; i < N; i++) {
    if (!land[i] || comp[i] >= 0) continue;
    const cells = [i];
    comp[i] = comps.length;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], x = c % GW, y = (c - x) / GW;
      const nbs = [x > 0 ? c - 1 : -1, x < GW - 1 ? c + 1 : -1, y > 0 ? c - GW : -1, y < GH - 1 ? c + GW : -1];
      for (const nb of nbs) if (nb >= 0 && land[nb] && comp[nb] < 0) { comp[nb] = comps.length; cells.push(nb); }
    }
    comps.push(cells);
  }
  const MAIN_MIN = 420; // ~13 mil km²
  const mains = comps.map((cells, i) => ({ i, cells })).filter((c) => c.cells.length >= MAIN_MIN).sort((a, b) => b.cells.length - a.cells.length);

  // ---- 3. reinos (massas grandes divididas) e províncias
  const costOf = (c, nb) => 1 + 1.6 * fbm((nb % GW) * 0.06 + 300, Math.floor(nb / GW) * 0.06, 4) + 2.5 * Math.max(0, elev[nb] - 0.6) + 2 * Math.abs(elev[nb] - elev[c]);
  const realmCost = (c, nb) => 1 + 4 * Math.max(0, elev[nb] - 0.55) + 3 * Math.abs(elev[nb] - elev[c]);
  const realms = []; // { cells }
  for (const m of mains) {
    const n = spec.realmCells ? Math.max(1, Math.round(m.cells.length / spec.realmCells)) : 1;
    if (n === 1) { realms.push({ cells: m.cells, comp: m.i }); continue; }
    const set = new Set(m.cells);
    for (const g of partition(m.cells, n, (c) => set.has(c), realmCost, rand, GW)) realms.push({ cells: g, comp: m.i });
  }
  const realmOf = new Int32Array(N).fill(-1);
  realms.forEach((r, ri) => { for (const c of r.cells) realmOf[c] = ri; });
  const label = new Int32Array(N).fill(-1);
  const provinces = []; // { island, cells: [] }
  realms.forEach((r, ri) => {
    const n = Math.max(1, Math.round(r.cells.length / spec.provinceCells));
    const groups = partition(r.cells, n, (c) => realmOf[c] === ri, costOf, rand, GW);
    for (const g of groups) {
      for (const c of g) label[c] = provinces.length;
      provinces.push({ island: ri, cells: [] });
    }
  });
  // ilhotas: entram na província da terra principal mais próxima (até ~45 células)
  const mainCellsSample = [];
  for (let i = 0; i < N; i += 7) if (label[i] >= 0) mainCellsSample.push(i);
  for (const cells of comps) {
    if (cells.length >= MAIN_MIN) continue;
    const c0 = cells[Math.floor(cells.length / 2)];
    const x0 = c0 % GW, y0 = Math.floor(c0 / GW);
    let best = -1, bd = Infinity;
    for (const c of mainCellsSample) {
      const d = (c % GW - x0) ** 2 + (Math.floor(c / GW) - y0) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    if (best < 0 || bd > 45 * 45) continue;
    for (const c of cells) label[c] = label[best];
  }
  for (let i = 0; i < N; i++) if (label[i] >= 0) provinces[label[i]].cells.push(i);

  // ---- nomes
  const usedRoots = new Set();
  const pickRoot = () => {
    for (let t = 0; t < 200; t++) {
      const r = ROOTS[Math.floor(rand() * ROOTS.length)];
      if (!usedRoots.has(r[0])) { usedRoots.add(r[0]); return r; }
    }
    return ROOTS[Math.floor(rand() * ROOTS.length)];
  };
  const coastAt = (c) => {
    const x = c % GW, y = (c - x) / GW;
    return (x > 0 && !land[c - 1]) || (x < GW - 1 && !land[c + 1]) || (y > 0 && !land[c - GW]) || (y < GH - 1 && !land[c + GW]);
  };
  const realmNames = realms.map((_, i) => spec.names[i % spec.names.length]);
  const landElev = [];
  for (let i = 0; i < N; i += 3) if (label[i] >= 0) landElev.push(elev[i]);
  landElev.sort((a, b) => a - b);
  const q = (f) => landElev[Math.floor(f * (landElev.length - 1))];
  const Q = { q20: q(0.2), q55: q(0.55), q72: q(0.72), q88: q(0.88) };
  for (const p of provinces) {
    p.meanElev = p.cells.reduce((s, c) => s + elev[c], 0) / Math.max(1, p.cells.length);
    p.coastShare = p.cells.filter(coastAt).length / Math.sqrt(Math.max(1, p.cells.length));
  }
  const byElev = provinces.slice().sort((a, b) => b.meanElev - a.meanElev);
  const byCoast = provinces.slice().sort((a, b) => b.coastShare - a.coastShare);
  for (const p of provinces) {
    const er = byElev.indexOf(p) / provinces.length;
    const cr = byCoast.indexOf(p) / provinces.length;
    const kind = er < 0.28 ? 'serra' : cr < 0.55 ? 'costa' : 'interior';
    const pre = PREFIX[kind][Math.floor(rand() * PREFIX[kind].length)];
    const [root, g] = pickRoot();
    p.name = `${pre} d${g} ${root}`;
    p.kind = kind;
  }

  // ---- 4. poligonização: faixas horizontais por província -> dissolve
  const rects = [];
  for (let y = 0; y < GH; y++) {
    let x = 0;
    while (x < GW) {
      const l = label[idx(x, y)];
      let e = x + 1;
      while (e < GW && label[idx(e, y)] === l) e++;
      if (l >= 0) rects.push({ type: 'Feature', properties: { l }, geometry: { type: 'Polygon', coordinates: [[[x, y], [e, y], [e, y + 1], [x, y + 1], [x, y]]] } });
      x = e;
    }
  }
  const dissolved = await ms('-i in.json -dissolve2 l -o out.json format=geojson', { type: 'FeatureCollection', features: rects });
  const topo = topology({ f: dissolved });
  const arcs = topo.arcs.map((a) => {
    const closed = a.length > 3 && a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1];
    return chaikin(a, closed, 2);
  });
  const ringFrom = (arcIdx) => {
    const ring = [];
    for (const ai of arcIdx) {
      const a = ai < 0 ? arcs[~ai].slice().reverse() : arcs[ai];
      for (let k = ring.length ? 1 : 0; k < a.length; k++) ring.push(a[k]);
    }
    return ring;
  };
  const toLonLat = (p) => [Math.round((X0 + p[0] * CELL) * 1e5) / 1e5, Math.round((Y1 - p[1] * CELL) * 1e5) / 1e5];
  const features = [];
  topo.objects.f.geometries.forEach((g) => {
    const l = g.properties.l;
    const prov = provinces[l];
    let polys;
    if (g.type === 'Polygon') polys = [g.arcs.map(ringFrom)];
    else if (g.type === 'MultiPolygon') polys = g.arcs.map((poly) => poly.map(ringFrom));
    else return;
    const coords = polys.map((rings) => rings.map((r) => r.map(toLonLat)));
    const adm0 = `${spec.code}${prov.island}`;
    const code = `${adm0}-${String(l).padStart(2, '0')}`;
    features.push({
      type: 'Feature',
      properties: { adm0_a3: adm0, iso_3166_2: code, adm1_code: code, name_pt: prov.name, name: prov.name, region: '' },
      geometry: { type: 'MultiPolygon', coordinates: coords },
    });
  });

  // ---- países (ilhas), cidades (pesos de população) e terreno
  const countries = new Map();
  realms.forEach((m, i) => {
    const km2 = m.cells.length * 31;
    const pop = Math.round(km2 * (40 + rand() * 70));
    const gdppc = 9000 + rand() * 16000;
    const code = `${spec.code}${i}`;
    countries.set(code, { code, name: realmNames[i], pop, gdp: (pop * gdppc) / 1e6, income: gdppc > 18000 ? 2 : 3, continent: cfg.name, subregion: '' });
  });
  const cities = [];
  for (let k = 0; k < 320; k++) {
    const c = Math.floor(rand() * N);
    if (label[c] < 0) continue;
    const coastal = coastAt(c);
    if (!coastal && rand() < 0.5) continue;
    const x = c % GW, y = (c - x) / GW;
    cities.push({ c: toLonLat([x + 0.5, y + 0.5]), pop: Math.round(15000 + rand() ** 2 * 160_000) });
  }
  const terrainAt = (lonlat) => {
    const x = Math.min(GW - 1, Math.max(0, Math.floor((lonlat[0] - X0) / CELL)));
    const y = Math.min(GH - 1, Math.max(0, Math.floor((Y1 - lonlat[1]) / CELL)));
    const c = idx(x, y);
    const e = elev[c], m = moist[c];
    if (e > Q.q88) return 'montanha';
    if (e > Q.q72) return m > 0.5 ? 'colinas' : 'planalto';
    if (e < Q.q20 && m > 0.6) return 'pantano';
    if (m > 0.52) return 'floresta';
    if (m < 0.3) return 'deserto';
    return 'planicie';
  };

  return {
    cfg,
    data: { admin1: { features }, countries, cities, terrainPolys: [], terrainAt },
  };
}
