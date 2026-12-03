// Camada do PaintWar sobre o mapa de mosaico: a tinta de cada facção (uma
// imagem com um pixel por célula, ampliada com suavização e multiplicada
// sobre as tesselas só no trecho que mudou), as bordas em tom mais escuro, nomes e tropas no meio
// de cada mancha, obras, barcos, disparos de solvente e as frentes ativas.
import { cellCenter, LAND } from '../game/paint/grid';
import { fill, fmtN, type PaintGame } from '../game/paint/engine';
import { PAINT } from '../game/paint/rules';
import type { PaintBuildingKind } from '../game/paint/types';
import { drawGlyph, type GlyphId } from './glyphs';
import { PERF } from '../app/perf';
import type { MapLayer, MapView, PaintSource } from './mapview';

export interface PaintUI {
  /** célula sob o ponteiro (−1 = nenhuma) */
  hover: number;
  /** o que um clique faz: atacar/expandir, construir ou lançar solvente */
  tool: 'attack' | 'build' | 'solvent';
  build: PaintBuildingKind;
  reducedMotion: boolean;
}

const GLYPH: Record<PaintBuildingKind, GlyphId> = { cidade: 'urban_center', fabrica: 'commercial_hub', forte: 'city_defense', porto: 'naval_base' };

function hexRGB(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export class PaintLayer implements MapLayer {
  private game: PaintGame;
  private view: MapView;
  private me: number;
  ui: PaintUI = { hover: -1, tool: 'attack', build: 'cidade', reducedMotion: false };
  timeFn: () => number;

  /** imagem da tinta: um pixel por célula da grade */
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private seen: Int16Array;
  private version = 0;
  private lastCheck = 0;
  /** trecho (em células) mudado desde a última entrega ao mapa; null = nada */
  private pending: [number, number, number, number] | null = null;
  private pendingAll = true;
  private colors: Array<{ inner: [number, number, number]; edge: [number, number, number] }> = [];

  private labels: Array<{ p: number; c: number; r: number }> = [];
  private labelsAt = 0;
  /** distância até a borda, numa grade com metade da resolução */
  private dist: Float32Array;
  private coarse: Int16Array;

  constructor(game: PaintGame, view: MapView, me: number) {
    this.game = game;
    this.view = view;
    this.me = me;
    this.timeFn = () => game.state.timeS;
    const { w, h } = game.grid;
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(w, h);
    this.seen = new Int16Array(w * h).fill(-1);
    const cw = Math.ceil(w / 2), ch = Math.ceil(h / 2);
    this.dist = new Float32Array(cw * ch);
    this.coarse = new Int16Array(cw * ch);
    this.refreshColors();
    this.repaintAll();
  }

  /** O estado pode ser trocado inteiro (cliente que recebe um retrato novo). */
  setGame(game: PaintGame): void {
    this.game = game;
    this.refreshColors();
    this.repaintAll();
  }

  private refreshColors(): void {
    const s = this.game.state;
    this.colors = s.players.map((_, p) => {
      const f = fill(s, p);
      const a = hexRGB(f.fill), b = hexRGB(f.ink);
      // borda: entre a cor e a tinta escura da facção
      return { inner: a, edge: [Math.round(a[0] * 0.4 + b[0] * 0.6), Math.round(a[1] * 0.4 + b[1] * 0.6), Math.round(a[2] * 0.4 + b[2] * 0.6)] };
    });
  }

  /** Cor de uma célula: miolo translúcido, borda (vizinho de outro dono) escura. */
  private color(c: number): void {
    const { grid, state } = this.game;
    const d = this.img.data;
    const k = c * 4;
    const v = grid.kind[c] === LAND ? state.own[c] : -2;
    if (v < 0) { d[k + 3] = 0; return; }
    const w = grid.w, kind = grid.kind, own = state.own;
    const x = c % w;
    const diff = (j: number) => kind[j] === LAND && own[j] !== v;
    const edge = (x > 0 && diff(c - 1)) || (x < w - 1 && diff(c + 1)) || (c >= w && diff(c - w)) || (c + w < own.length && diff(c + w));
    const col = this.colors[v] ?? { inner: [128, 128, 128], edge: [60, 60, 60] };
    const rgb = edge ? col.edge : col.inner;
    d[k] = rgb[0];
    d[k + 1] = rgb[1];
    d[k + 2] = rgb[2];
    d[k + 3] = edge ? 255 : 218;
  }

  private repaintAll(): void {
    const own = this.game.state.own;
    for (let c = 0; c < own.length; c++) this.color(c);
    this.seen.set(own);
    this.ctx.putImageData(this.img, 0, 0);
    this.version++;
    this.pendingAll = true;
    this.labelsAt = 0;
  }

  /** Confere o que mudou desde a última olhada e repinta só esse trecho. */
  private sync(): void {
    const { grid, state: s, rt } = this.game;
    if (this.colors.length !== s.players.length) this.refreshColors();
    const own = s.own, seen = this.seen, w = grid.w, h = grid.h;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    const touch = (c: number) => {
      seen[c] = own[c];
      const x = c % w, y = (c - x) / w;
      this.color(c);
      if (x > 0) this.color(c - 1);
      if (x < w - 1) this.color(c + 1);
      if (y > 0) this.color(c - w);
      if (y < h - 1) this.color(c + w);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    };
    if (rt.changedOverflow) {
      // a lista do motor estourou (ou é a primeira leitura): grade inteira
      for (let c = 0; c < own.length; c++) if (own[c] !== seen[c]) touch(c);
      rt.changedOverflow = false;
    } else {
      for (const c of rt.changed) if (own[c] !== seen[c]) touch(c);
    }
    rt.changed.length = 0;
    if (x1 < 0) return;
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(w - 1, x1 + 1); y1 = Math.min(h - 1, y1 + 1);
    this.ctx.putImageData(this.img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    const p = this.pending;
    this.pending = p ? [Math.min(p[0], x0), Math.min(p[1], y0), Math.max(p[2], x1), Math.max(p[3], y1)] : [x0, y0, x1, y1];
    this.version++;
  }

  source(): PaintSource {
    const now = performance.now();
    if (now - this.lastCheck > PERF.paintMs) {
      this.lastCheck = now;
      this.sync();
    }
    const dirty = this.pendingAll ? null : this.pending;
    return { canvas: this.canvas, version: this.version, cell: this.game.grid.cell, dirty };
  }

  /** O mapa já levou o trecho mudado para a imagem dele. */
  taken(): void {
    this.pending = null;
    this.pendingAll = false;
  }

  animating(): boolean {
    const s = this.game.state;
    return !this.ui.reducedMotion && (s.boats.length > 0 || s.bombs.length > 0 || s.phase === 'spawn');
  }

  // ------------------------------------------------------------ rótulos

  /**
   * Ponto mais "fundo" de cada facção (o mais longe das bordas), por uma
   * transformada de distância em duas passadas sobre a grade.
   */
  private computeLabels(): void {
    const { grid, state: s } = this.game;
    // metade da resolução: dono do canto de cada bloco 2×2
    const w = Math.ceil(grid.w / 2), h = Math.ceil(grid.h / 2);
    const own = this.coarse, d = this.dist, src = s.own, gw = grid.w;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) own[y * w + x] = src[y * 2 * gw + x * 2];
    const D = 1.4142;
    for (let c = 0; c < own.length; c++) d[c] = own[c] >= 0 ? 1e9 : 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = y * w + x;
        const o = own[c];
        if (o < 0) continue;
        let v = d[c];
        if (x > 0) { const a = own[c - 1] === o ? d[c - 1] : 0; if (a + 1 < v) v = a + 1; } else v = 1;
        if (y > 0) {
          const a = own[c - w] === o ? d[c - w] : 0; if (a + 1 < v) v = a + 1;
          if (x > 0) { const b = own[c - w - 1] === o ? d[c - w - 1] : 0; if (b + D < v) v = b + D; }
          if (x < w - 1) { const b = own[c - w + 1] === o ? d[c - w + 1] : 0; if (b + D < v) v = b + D; }
        } else v = 1;
        d[c] = v;
      }
    }
    const best = new Map<number, { c: number; r: number }>();
    for (let y = h - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const c = y * w + x;
        const o = own[c];
        if (o < 0) continue;
        let v = d[c];
        if (x < w - 1) { const a = own[c + 1] === o ? d[c + 1] : 0; if (a + 1 < v) v = a + 1; } else v = 1;
        if (y < h - 1) {
          const a = own[c + w] === o ? d[c + w] : 0; if (a + 1 < v) v = a + 1;
          if (x < w - 1) { const b = own[c + w + 1] === o ? d[c + w + 1] : 0; if (b + D < v) v = b + D; }
          if (x > 0) { const b = own[c + w - 1] === o ? d[c + w - 1] : 0; if (b + D < v) v = b + D; }
        } else v = 1;
        d[c] = v;
        const b = best.get(o);
        if (!b || v > b.r) best.set(o, { c, r: v });
      }
    }
    // de volta para a grade inteira: célula e raio em células
    this.labels = [...best].map(([p, b]) => {
      const x = b.c % w, y = (b.c - x) / w;
      return { p, c: Math.min(grid.h - 1, y * 2) * gw + Math.min(gw - 1, x * 2), r: b.r * 2 };
    });
  }

  // ------------------------------------------------------------ desenho

  drawMap(g: CanvasRenderingContext2D, px: number, now: number): void {
    const { grid, state: s } = this.game;
    const cell = grid.cell;
    const t = this.timeFn();
    // frentes em que você está: contorno pulsante do ponto de foco
    // barcos: trajeto e casco
    for (const b of s.boats) {
      const pts = b.path.map((c) => cellCenter(grid, c));
      if (pts.length < 2) continue;
      const mine = b.p === this.me;
      const col = fill(s, b.p);
      if (mine) {
        g.strokeStyle = 'rgba(251,243,226,0.55)';
        g.lineWidth = 1.4 * px;
        g.setLineDash([5 * px, 5 * px]);
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (const [x, y] of pts) g.lineTo(x, y);
        g.stroke();
        g.setLineDash([]);
      }
      const f = Math.min(1, Math.max(0, (t - b.departS) / Math.max(0.01, b.arriveS - b.departS)));
      const [x, y, ang] = along(pts, f);
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      const k = Math.max(cell * 0.9, 7 * px);
      g.fillStyle = col.fill;
      g.strokeStyle = 'rgba(20,14,10,0.9)';
      g.lineWidth = 1.2 * px;
      g.beginPath();
      g.moveTo(k * 1.2, 0);
      g.lineTo(k * 0.4, k * 0.55);
      g.lineTo(-k, k * 0.55);
      g.lineTo(-k * 0.8, -k * 0.55);
      g.lineTo(k * 0.4, -k * 0.55);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#FBF3E2';
      g.fillRect(-k * 0.35, -k * 0.25, k * 0.6, k * 0.5);
      g.restore();
    }
    // solvente: arco do ponto de lançamento até o alvo e o círculo do respingo
    for (const b of s.bombs) {
      const [ax, ay] = cellCenter(grid, b.from), [bx, by] = cellCenter(grid, b.to);
      const f = Math.min(1, Math.max(0, (t - b.departS) / Math.max(0.01, b.arriveS - b.departS)));
      const mx = (ax + bx) / 2, my = (ay + by) / 2 - Math.hypot(bx - ax, by - ay) * 0.25;
      const q = (u: number): [number, number] => [(1 - u) * (1 - u) * ax + 2 * (1 - u) * u * mx + u * u * bx, (1 - u) * (1 - u) * ay + 2 * (1 - u) * u * my + u * u * by];
      g.strokeStyle = 'rgba(251,243,226,0.4)';
      g.lineWidth = 1.2 * px;
      g.setLineDash([3 * px, 6 * px]);
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo(mx, my, bx, by);
      g.stroke();
      g.setLineDash([]);
      const [x, y] = q(f);
      g.fillStyle = fill(s, b.p).fill;
      g.strokeStyle = '#FBF3E2';
      g.lineWidth = 1.5 * px;
      g.beginPath();
      g.arc(x, y, Math.max(cell * 0.8, 4 * px), 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.strokeStyle = 'rgba(226,182,74,0.85)';
      g.lineWidth = 2 * px;
      g.beginPath();
      g.arc(bx, by, PAINT.solvent.radius * cell, 0, Math.PI * 2);
      g.stroke();
    }
    // mira da ferramenta sob o ponteiro
    const hv = this.ui.hover;
    if (hv >= 0) {
      const [hx, hy] = cellCenter(grid, hv);
      let r = 0;
      if (s.phase === 'spawn') r = PAINT.spawnRadius * cell;
      else if (this.ui.tool === 'solvent') r = PAINT.solvent.radius * cell;
      else if (this.ui.tool === 'build') r = (this.ui.build === 'forte' ? PAINT.build.fortRadius : PAINT.build.gap) * cell;
      if (r) {
        g.strokeStyle = this.ui.tool === 'solvent' && s.phase !== 'spawn' ? 'rgba(226,182,74,0.95)' : 'rgba(251,243,226,0.95)';
        g.lineWidth = 2 * px;
        g.setLineDash([6 * px, 4 * px]);
        g.beginPath();
        g.arc(hx, hy, r, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
    }
    // seu ponto de nascimento durante a escolha
    if (s.phase === 'spawn' && this.me >= 0 && s.players[this.me]?.spawned) {
      const [x, y] = cellCenter(grid, s.players[this.me].spawnCell);
      const pulse = this.ui.reducedMotion ? 1 : 0.6 + 0.4 * Math.sin(now / 240);
      g.strokeStyle = `rgba(226,182,74,${pulse})`;
      g.lineWidth = 3 * px;
      g.beginPath();
      g.arc(x, y, (PAINT.spawnRadius + 2) * cell, 0, Math.PI * 2);
      g.stroke();
    }
  }

  drawScreen(g: CanvasRenderingContext2D, now: number): void {
    const { grid, state: s } = this.game;
    const v = this.view;
    const cellPx = grid.cell * v.scale;
    if (now - this.labelsAt > PERF.labelsMs) {
      this.labelsAt = now;
      this.computeLabels();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const [vx0, vy0, vx1, vy1] = v.viewBox();

    // obras
    const tk = Math.max(1.3, Math.min(2.8, cellPx * 0.64));
    for (const b of s.buildings) {
      const [x, y] = cellCenter(grid, b.cell);
      if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
      if (cellPx < 0.8 && b.p !== this.me) continue;
      const [sx, sy] = v.toScreen(x, y);
      const col = fill(s, b.p);
      drawGlyph(g, GLYPH[b.kind], sx, sy, tk, '#FBF3E2', col.fill, 'rgba(20,14,10,0.82)');
    }

    // nomes e tropas no miolo de cada mancha
    for (const l of this.labels) {
      const pl = s.players[l.p];
      if (!pl) continue;
      const rpx = l.r * cellPx;
      if (rpx < 9) continue;
      const [x, y] = cellCenter(grid, l.c);
      if (x < vx0 - 200 || x > vx1 + 200 || y < vy0 - 200 || y > vy1 + 200) continue;
      const [sx, sy] = v.toScreen(x, y);
      const size = Math.min(30, rpx * 0.42);
      if (size < 7) continue;
      const name = pl.name;
      let font = `700 ${size.toFixed(1)}px "Alegreya Sans", sans-serif`;
      g.font = font;
      const tw = g.measureText(name).width;
      let fs = size;
      if (tw > rpx * 2.3) {
        fs = size * ((rpx * 2.3) / tw);
        if (fs < 7) fs = 0;
        font = `700 ${fs.toFixed(1)}px "Alegreya Sans", sans-serif`;
        g.font = font;
      }
      const mine = l.p === this.me;
      if (fs) {
        g.strokeStyle = 'rgba(20,14,10,0.7)';
        g.lineWidth = Math.max(2, fs * 0.22);
        g.strokeText(name, sx, sy - size * 0.38);
        g.fillStyle = mine ? '#F6D77C' : '#FBF3E2';
        g.fillText(name, sx, sy - size * 0.38);
      }
      const ts = Math.max(8, size * 0.82);
      g.font = `600 ${ts.toFixed(1)}px "Alegreya Sans", sans-serif`;
      const txt = fmtN(pl.troops);
      g.strokeStyle = 'rgba(20,14,10,0.7)';
      g.lineWidth = Math.max(2, ts * 0.22);
      g.strokeText(txt, sx, sy + (fs ? size * 0.5 : 0));
      g.fillStyle = '#FBF3E2';
      g.fillText(txt, sx, sy + (fs ? size * 0.5 : 0));
    }

    // frentes ativas: tropas ainda em marcha, junto do avanço
    g.font = '700 12px "Alegreya Sans", sans-serif';
    for (const a of s.attacks) {
      if (!a.ax) continue;
      if (a.p !== this.me && a.target !== this.me && cellPx < 1.25) continue;
      const [sx, sy] = v.toScreen(a.ax, a.ay);
      if (sx < -40 || sy < -40 || sx > v.canvas.clientWidth + 40 || sy > v.canvas.clientHeight + 40) continue;
      const txt = `${a.target === this.me ? '⚔ ' : ''}${fmtN(a.troops)}`;
      const w = g.measureText(txt).width + 10;
      const col = fill(s, a.p);
      g.fillStyle = 'rgba(20,14,10,0.78)';
      g.fillRect(sx - w / 2, sy - 9, w, 18);
      g.fillStyle = col.fill;
      g.fillRect(sx - w / 2, sy - 9, 3, 18);
      g.fillStyle = a.target === this.me ? '#F2A08F' : '#FBF3E2';
      g.fillText(txt, sx + 1.5, sy + 0.5);
    }
  }
}

/** Ponto e direção a uma fração f do comprimento de uma linha. */
function along(pts: Array<[number, number]>, f: number): [number, number, number] {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let want = total * f;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const d = Math.hypot(bx - ax, by - ay);
    if (want <= d || i === pts.length - 1) {
      const k = d ? Math.min(1, want / d) : 0;
      return [ax + (bx - ax) * k, ay + (by - ay) * k, Math.atan2(by - ay, bx - ax)];
    }
    want -= d;
  }
  return [pts[0][0], pts[0][1], 0];
}
