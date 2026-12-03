// Renderizador do mapa em Canvas 2D. Nenhum território vira elemento DOM:
// os contornos são Path2D em unidades do mapa, agrupados por dono, com
// texturas de mosaico por cima. Também faz o teste de clique, a câmera
// (arrastar, roda do mouse, pinça) e as animações de troca de dono.
import { FACTION_STYLES, type FactionStyle } from '../game/config/factions';
import type { BuildingType } from '../game/config/buildings';
import type { Game } from '../game/engine/core';
import { otherSide, type Sector } from '../game/map/graph';
import { sectorUsable } from '../game/systems/disputes';
import { isEntrepot } from '../game/systems/trade';
import { onPerfChange, PERF, reportFrame } from '../app/perf';
import { drawGlyph, type GlyphId } from './glyphs';
import { landOverlayTile, patternTile, seaTile, TESS } from './textures';

export type ViewMode = 'normal' | 'spawn' | 'dispute' | 'trade' | 'menu' | 'paint';

/**
 * Camada extra desenhada por cima da terra (modo PaintWar): uma imagem em
 * resolução de grade, ampliada com suavização e recortada pela costa real,
 * e desenhos livres em unidades do mapa e em pixels de tela.
 */
export interface PaintSource {
  canvas: HTMLCanvasElement;
  version: number;
  /** lado de um pixel da imagem, em unidades do mapa */
  cell: number;
  /** trecho mudado desde a última entrega, em pixels da imagem (null = tudo) */
  dirty: [number, number, number, number] | null;
}

export interface MapLayer {
  /** imagem da tinta (1 pixel por célula) que cobre o mapa inteiro, e sua versão */
  source(): PaintSource | null;
  /** o mapa levou o trecho mudado para a imagem dele */
  taken(): void;
  drawMap(g: CanvasRenderingContext2D, px: number, now: number): void;
  drawScreen(g: CanvasRenderingContext2D, now: number): void;
  /** há algo se mexendo (barcos, disparos): quadros mais frequentes */
  animating(): boolean;
}

export interface ViewUI {
  mode: ViewMode;
  selected: number;
  disputeTarget: number;
  sectorId: string;
  tradeFrom: number;
  showLabels: boolean;
  reducedMotion: boolean;
}

export interface ViewCallbacks {
  onHover?: (t: number, x: number, y: number) => void;
  onClick?: (t: number, sectorId: string | null) => void;
  onCamera?: () => void;
  /** clique (sem arrastar) em unidades do mapa */
  onTap?: (mx: number, my: number) => void;
  /** ponteiro sobre o mapa, em unidades do mapa e de tela (NaN ao sair) */
  onPoint?: (mx: number, my: number, sx: number, sy: number) => void;
}

const NEUTRAL = '#D6CCB6';
const NEUTRAL_INK = '#7A6E59';
const INERT = '#8D8574';
/** margem das camadas em cache além da tela, em fração da largura/altura por lado */
const CACHE_PAD = 0.15;
const GOLD = '#E2B64A';
const INK = '#16110D';

interface FlipAnim { t: number; start: number; from: string; to: string; fromStyle: number; ox: number; oy: number }
interface MarkerGeom { len: number[]; total: number }

const BUILD_ORDER: BuildingType[] = ['urban_center', 'commercial_hub', 'land_base', 'naval_base', 'air_base', 'city_defense'];

export class MapView {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private game: Game | null = null;
  private human = -1;
  private ui: ViewUI = { mode: 'normal', selected: -1, disputeTarget: -1, sectorId: '', tradeFrom: -1, showLabels: true, reducedMotion: false };
  private cb: ViewCallbacks;
  timeFn: () => number = () => this.game?.state.timeS ?? 0;

  // câmera: centro em unidades do mapa e escala (px CSS por unidade)
  cx = 0;
  cy = 0;
  scale = 0.1;
  private minScale = 0.01;
  private maxScale = 4;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private fly: { from: [number, number, number]; to: [number, number, number]; start: number; dur: number } | null = null;
  private lastMove = 0;

  // geometria
  private paths: Path2D[] = [];
  private landAll: Path2D | null = null;
  /** só a costa (bordas que nenhum outro território compartilha) */
  private coast: Path2D | null = null;
  /** todas as bordas, cada trecho uma única vez (costa + limites internos) */
  private edges: Path2D | null = null;
  /** contorno da projeção: o "painel" do mosaico */
  private panel: Path2D | null = null;
  private grid: number[][] = [];
  private gridN = 48;
  private hitCtx: CanvasRenderingContext2D;

  // estado derivado de posse (recalculado quando muda)
  private ownerSig = -1;
  private owners: Int16Array = new Int16Array(0);
  private groupPaths = new Map<number, Path2D>();
  private frontier: Path2D | null = null;
  private flips: FlipAnim[] = [];

  // texturas
  private overlay: CanvasPattern | null = null;
  private sea: CanvasPattern | null = null;
  private patterns = new Map<number, CanvasPattern | null>();
  private seaCache: HTMLCanvasElement;
  /** terra (cores, padrões, película e contornos), refeita só quando a vista ou a posse muda */
  private landCache: HTMLCanvasElement;
  /** vista (centro e escala) em que as camadas em cache foram desenhadas; elas
   *  cobrem uma margem além da tela, então mover a câmera só desloca a imagem */
  private cacheView: { cx: number; cy: number; sc: number; low: boolean } | null = null;
  /** trecho da terra (em unidades do mapa) a redesenhar por troca de dono; 'all' = tudo */
  private landDirty: [number, number, number, number] | 'all' | null = 'all';
  private markerGeom = new Map<string, MarkerGeom>();
  private textW = new Map<string, number>();

  private raf = 0;
  /** algo mudou de verdade (câmera, interface, posse): redesenha já */
  private dirty = true;
  /** só animação de ambiente (rotas, pulso, marcadores): ~30 quadros/s bastam */
  private anim = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
  private pinch: { d: number; scale: number; mx: number; my: number } | null = null;
  private hoverT = -1;
  private destroyed = false;
  private ro: ResizeObserver;
  private layer: MapLayer | null = null;
  /** tinta já recortada pela terra, nas mesmas coordenadas da terra em cache */
  private paintCache: HTMLCanvasElement;
  /** terra em cache com a tinta já multiplicada: um só desenho por quadro */
  private compCache: HTMLCanvasElement;
  private compValid = false;
  private landMask: HTMLCanvasElement;
  private offPerf: () => void;
  private sleep = 0;
  private maskValid = false;
  private paintVer = -1;

  constructor(canvas: HTMLCanvasElement, cb: ViewCallbacks = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false })!;
    this.cb = cb;
    this.hitCtx = document.createElement('canvas').getContext('2d')!;
    this.seaCache = document.createElement('canvas');
    this.landCache = document.createElement('canvas');
    this.paintCache = document.createElement('canvas');
    this.compCache = document.createElement('canvas');
    this.landMask = document.createElement('canvas');
    this.offPerf = onPerfChange(() => this.resize());
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    this.bindInput();
    this.makeTextures();
    this.raf = requestAnimationFrame(this.loop);
  }

  /**
   * Laço de quadros. Quando nada se mexe, dorme por um intervalo em vez de
   * pedir um quadro a cada atualização da tela; qualquer gesto acorda.
   */
  private loop = () => {
    this.raf = 0;
    if (this.destroyed) return;
    const drew = this.frame();
    if (drew || this.dirty || this.fly || this.flips.length || performance.now() - this.lastMove < 400) {
      this.raf = requestAnimationFrame(this.loop);
    } else {
      this.sleep = window.setTimeout(() => {
        this.sleep = 0;
        if (!this.raf && !this.destroyed) this.raf = requestAnimationFrame(this.loop);
      }, Math.max(16, (this.anim ? PERF.ambientMs : PERF.idleMs) - 12));
    }
  };

  /** Pede um quadro já (gesto, mudança de estado). */
  private wake(): void {
    if (this.destroyed || this.raf) return;
    if (this.sleep) { clearTimeout(this.sleep); this.sleep = 0; }
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.sleep);
    this.offPerf();
    this.ro.disconnect();
    this.unbind();
  }

  private makeTextures(): void {
    const g = this.g;
    this.overlay = g.createPattern(landOverlayTile(), 'repeat');
    this.sea = g.createPattern(seaTile(), 'repeat');
    FACTION_STYLES.forEach((st, i) => {
      const tile = patternTile(st.pattern, st.ink, 0.5);
      this.patterns.set(i, tile ? g.createPattern(tile, 'repeat') : null);
    });
  }

  setGame(game: Game | null, human = -1): void {
    this.game = game;
    this.human = human;
    this.ownerSig = -1;
    this.flips = [];
    this.markerGeom.clear();
    this.cacheView = null;
    this.landDirty = 'all';
    if (!game) return;
    const map = game.map;
    this.paths = map.territories.map((t) => {
      const p = new Path2D();
      for (const r of t.rings) {
        p.moveTo(r[0], r[1]);
        for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
        p.closePath();
      }
      return p;
    });
    const all = new Path2D();
    for (const p of this.paths) all.addPath(p);
    this.landAll = all;
    const { coast, inner } = splitEdges(map.territories.map((t) => t.rings));
    this.coast = coast;
    const edges = new Path2D();
    edges.addPath(coast);
    edges.addPath(inner);
    this.edges = edges;
    this.gridN = map.playable.length > 600 ? 128 : 48;
    const ol = map.outline;
    if (ol && ol.length >= 6) {
      const pp = new Path2D();
      pp.moveTo(ol[0], ol[1]);
      for (let i = 2; i < ol.length; i += 2) pp.lineTo(ol[i], ol[i + 1]);
      pp.closePath();
      this.panel = pp;
    } else {
      const pp = new Path2D();
      pp.rect(0, 0, map.width, map.height);
      this.panel = pp;
    }
    // grade para o teste de clique
    const N = this.gridN;
    this.grid = Array.from({ length: N * N }, () => []);
    map.territories.forEach((t, i) => {
      const [x0, y0, x1, y1] = t.bbox;
      const gx0 = Math.max(0, Math.floor((x0 / map.width) * N)), gx1 = Math.min(N - 1, Math.floor((x1 / map.width) * N));
      const gy0 = Math.max(0, Math.floor((y0 / map.height) * N)), gy1 = Math.min(N - 1, Math.floor((y1 / map.height) * N));
      for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) this.grid[gy * N + gx].push(i);
    });
    this.fitAll(false);
  }

  setLayer(layer: MapLayer | null): void {
    this.layer = layer;
    this.paintVer = -1;
    this.resize();
  }

  setUI(ui: Partial<ViewUI>): void {
    this.ui = { ...this.ui, ...ui };
    this.dirty = true;
    this.wake();
  }

  // ------------------------------------------------------------ câmera

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    // densidade de pixels limitada por um orçamento total: em telas grandes
    // com dpr 2 o canvas teria 8 milhões de pixels para redesenhar
    this.dpr = Math.max(1, Math.min(PERF.maxDpr, window.devicePixelRatio || 1, Math.sqrt(PERF.maxPixels / (this.w * this.h))));
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    const cw = Math.round(this.w * (1 + 2 * CACHE_PAD) * this.dpr);
    const ch = Math.round(this.h * (1 + 2 * CACHE_PAD) * this.dpr);
    this.seaCache.width = cw;
    this.seaCache.height = ch;
    this.landCache.width = cw;
    this.landCache.height = ch;
    // tinta e composição só existem no PaintWar
    const pw = this.layer ? cw : 1, ph = this.layer ? ch : 1;
    this.paintCache.width = pw;
    this.paintCache.height = ph;
    this.compCache.width = pw;
    this.compCache.height = ph;
    this.landMask.width = pw;
    this.landMask.height = ph;
    this.compValid = false;
    this.maskValid = false;
    this.paintVer = -1;
    this.cacheView = null;
    this.landDirty = 'all';
    if (this.game) this.updateLimits();
    this.dirty = true;
    this.wake();
  }

  private updateLimits(): void {
    if (!this.game) return;
    const m = this.game.map;
    const fit = Math.min(this.w / (m.width * 1.06), this.h / (m.height * 1.06));
    this.minScale = fit * 0.85;
    this.maxScale = fit * 28;
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale));
  }

  fitAll(animate = true): void {
    if (!this.game) return;
    this.updateLimits();
    const m = this.game.map;
    const s = Math.min(this.w / (m.width * 1.06), this.h / (m.height * 1.06));
    this.go(m.width / 2, m.height / 2, s, animate);
  }

  /**
   * Centraliza um território com os arredores à vista. Se a vista atual já
   * estiver mais próxima e o território couber nela, mantém o zoom.
   */
  focus(t: number, animate = true): void {
    if (!this.game) return;
    const m = this.game.map;
    const info = m.territories[t];
    const [x0, y0, x1, y1] = info.bbox;
    const bw = Math.max(x1 - x0, m.width * 0.08);
    const bh = Math.max(y1 - y0, m.height * 0.08);
    const s = Math.min(this.w / (bw * 3.4), this.h / (bh * 3.4), this.maxScale * 0.5);
    const fits = Math.min(this.w / ((x1 - x0) * 1.4), this.h / ((y1 - y0) * 1.4));
    const target = this.scale > s && this.scale <= fits ? this.scale : s;
    this.go(info.lx, info.ly, target, animate);
  }

  centerOn(x: number, y: number): void {
    this.go(x, y, this.scale, true);
  }

  private go(x: number, y: number, s: number, animate: boolean): void {
    s = Math.min(this.maxScale, Math.max(this.minScale, s));
    if (!animate || this.ui.reducedMotion) {
      this.cx = x; this.cy = y; this.scale = s; this.fly = null;
      this.moved();
      return;
    }
    this.fly = { from: [this.cx, this.cy, this.scale], to: [x, y, s], start: performance.now(), dur: 650 };
  }

  panBy(dx: number, dy: number): void {
    this.fly = null;
    this.cx += dx / this.scale;
    this.cy += dy / this.scale;
    this.clampCenter();
    this.moved();
  }

  zoomAt(factor: number, sx = this.w / 2, sy = this.h / 2): void {
    this.fly = null;
    const [mx, my] = this.toMap(sx, sy);
    const ns = Math.min(this.maxScale, Math.max(this.minScale, this.scale * factor));
    this.scale = ns;
    // mantém o ponto sob o cursor
    this.cx = mx - (sx - this.w / 2) / ns;
    this.cy = my - (sy - this.h / 2) / ns;
    this.clampCenter();
    this.moved();
  }

  private clampCenter(): void {
    if (!this.game) return;
    const m = this.game.map;
    this.cx = Math.min(m.width, Math.max(0, this.cx));
    this.cy = Math.min(m.height, Math.max(0, this.cy));
  }

  private moved(): void {
    this.lastMove = performance.now();
    this.dirty = true;
    this.wake();
    this.cb.onCamera?.();
  }

  toMap(sx: number, sy: number): [number, number] {
    return [(sx - this.w / 2) / this.scale + this.cx, (sy - this.h / 2) / this.scale + this.cy];
  }

  toScreen(mx: number, my: number): [number, number] {
    return [(mx - this.cx) * this.scale + this.w / 2, (my - this.cy) * this.scale + this.h / 2];
  }

  viewBox(): [number, number, number, number] {
    const [x0, y0] = this.toMap(0, 0);
    const [x1, y1] = this.toMap(this.w, this.h);
    return [x0, y0, x1, y1];
  }

  // ------------------------------------------------------------ entrada

  private handlers: Array<[string, EventListener, AddEventListenerOptions?]> = [];

  private bindInput(): void {
    const c = this.canvas;
    const on = (type: string, fn: EventListener, opts?: AddEventListenerOptions) => {
      c.addEventListener(type, fn, opts);
      this.handlers.push([type, fn, opts]);
    };
    on('pointerdown', (e) => this.onDown(e as PointerEvent));
    on('pointermove', (e) => this.onMove(e as PointerEvent));
    on('pointerup', (e) => this.onUp(e as PointerEvent));
    on('pointercancel', (e) => this.onUp(e as PointerEvent, true));
    on('pointerleave', () => {
      if (this.pointers.size) return;
      this.setHover(-1, 0, 0);
      this.cb.onPoint?.(NaN, NaN, NaN, NaN);
    });
    on('wheel', (e) => {
      const ev = e as WheelEvent;
      if (this.ui.mode === 'menu') return;
      ev.preventDefault();
      const r = c.getBoundingClientRect();
      const k = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.0016));
      this.zoomAt(k, ev.clientX - r.left, ev.clientY - r.top);
    }, { passive: false });
  }

  private unbind(): void {
    for (const [t, f, o] of this.handlers) this.canvas.removeEventListener(t, f, o);
    this.handlers = [];
  }

  private local(e: PointerEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private onDown(e: PointerEvent): void {
    if (this.ui.mode === 'menu') return;
    this.canvas.setPointerCapture(e.pointerId);
    const [x, y] = this.local(e);
    this.pointers.set(e.pointerId, { x, y });
    if (this.pointers.size === 1) {
      this.dragStart = { x, y, cx: this.cx, cy: this.cy, moved: false };
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const [mx, my] = this.toMap((a.x + b.x) / 2, (a.y + b.y) / 2);
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: this.scale, mx, my };
      if (this.dragStart) this.dragStart.moved = true;
    }
  }

  private onMove(e: PointerEvent): void {
    const [x, y] = this.local(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x, y });
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const ns = Math.min(this.maxScale, Math.max(this.minScale, this.pinch.scale * (d / Math.max(1, this.pinch.d))));
      this.scale = ns;
      const sx = (a.x + b.x) / 2, sy = (a.y + b.y) / 2;
      this.cx = this.pinch.mx - (sx - this.w / 2) / ns;
      this.cy = this.pinch.my - (sy - this.h / 2) / ns;
      this.clampCenter();
      this.moved();
      return;
    }
    const ds = this.dragStart;
    if (ds && this.pointers.size === 1) {
      const dx = x - ds.x, dy = y - ds.y;
      if (!ds.moved && Math.hypot(dx, dy) > 5) ds.moved = true;
      if (ds.moved) {
        this.fly = null;
        this.cx = ds.cx - dx / this.scale;
        this.cy = ds.cy - dy / this.scale;
        this.clampCenter();
        this.moved();
        this.canvas.style.cursor = 'grabbing';
      }
      return;
    }
    if (this.ui.mode === 'menu') return;
    const [mx, my] = this.toMap(x, y);
    this.cb.onPoint?.(mx, my, x, y);
    if (this.ui.mode === 'paint') return;
    this.setHover(this.hitTest(mx, my), x, y);
  }

  private onUp(e: PointerEvent, cancel = false): void {
    const ds = this.dragStart;
    const [x, y] = this.local(e);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 0) {
      this.canvas.style.cursor = '';
      this.dragStart = null;
      if (ds && !ds.moved && !cancel) {
        const [mx, my] = this.toMap(x, y);
        const sec = this.ui.mode === 'dispute' ? this.sectorAt(x, y) : null;
        if (this.ui.mode === 'paint') this.cb.onTap?.(mx, my);
        else this.cb.onClick?.(this.hitTest(mx, my), sec);
      }
    }
  }

  private setHover(t: number, x: number, y: number): void {
    if (t !== this.hoverT) {
      this.hoverT = t;
      this.dirty = true;
      this.wake();
    }
    this.cb.onHover?.(t, x, y);
  }

  hitTest(mx: number, my: number): number {
    if (!this.game) return -1;
    const m = this.game.map;
    const N = this.gridN;
    const gx = Math.floor((mx / m.width) * N), gy = Math.floor((my / m.height) * N);
    if (gx < 0 || gy < 0 || gx >= N || gy >= N) return -1;
    let found = -1;
    for (const i of this.grid[gy * N + gx]) {
      const [x0, y0, x1, y1] = m.territories[i].bbox;
      if (mx < x0 || mx > x1 || my < y0 || my > y1) continue;
      if (this.hitCtx.isPointInPath(this.paths[i], mx, my, 'evenodd')) {
        found = i;
        if (m.territories[i].playable) return i;
      }
    }
    return found;
  }

  /** Setor de disputa sob o ponteiro (em modo de disputa). */
  private sectorAt(sx: number, sy: number): string | null {
    if (!this.game || this.ui.disputeTarget < 0) return null;
    let best: string | null = null;
    let bd = 16;
    for (const sec of this.targetSectors()) {
      const [bx, by] = this.toScreen(sec.mx, sec.my);
      const d = Math.hypot(bx - sx, by - sy);
      if (d < bd) { bd = d; best = sec.id; }
      const p = sec.pts;
      for (let i = 2; i < p.length; i += 2) {
        const [x1, y1] = this.toScreen(p[i - 2], p[i - 1]);
        const [x2, y2] = this.toScreen(p[i], p[i + 1]);
        const dd = distSeg(sx, sy, x1, y1, x2, y2);
        if (dd < bd * 0.6) { bd = dd / 0.6; best = sec.id; }
      }
    }
    return best;
  }

  private targetSectors(): Sector[] {
    const game = this.game;
    const t = this.ui.disputeTarget;
    if (!game || t < 0) return [];
    const out: Sector[] = [];
    for (const l of game.map.links[t]) {
      if (game.state.terr[l.to].owner !== this.human) continue;
      out.push(...l.sectors);
    }
    return out;
  }

  // ------------------------------------------------------------ desenho

  private colorOf(owner: number, playable: boolean): string {
    if (!playable) return INERT;
    if (owner < 0 || !this.game) return NEUTRAL;
    return FACTION_STYLES[this.game.state.players[owner].style].fill;
  }

  /** Reagrupa caminhos por dono quando a posse muda; dispara animações. */
  private syncOwners(): void {
    const game = this.game!;
    const terr = game.state.terr;
    let sig = 0;
    for (const t of game.map.playable) sig = (Math.imul(sig, 31) + terr[t].owner + 2) | 0;
    if (sig === this.ownerSig && this.owners.length === terr.length) return;
    const first = this.ownerSig === -1 || this.owners.length !== terr.length;
    const now = performance.now();
    if (first) this.landDirty = 'all';
    else if (this.landDirty !== 'all') {
      for (const t of game.map.playable) {
        if (this.owners[t] === terr[t].owner) continue;
        const [x0, y0, x1, y1] = game.map.territories[t].bbox;
        const r: [number, number, number, number] | null = this.landDirty;
        this.landDirty = r ? [Math.min(r[0], x0), Math.min(r[1], y0), Math.max(r[2], x1), Math.max(r[3], y1)] : [x0, y0, x1, y1];
      }
    }
    if (!first && !this.ui.reducedMotion) {
      for (const t of game.map.playable) {
        const before = this.owners[t], after = terr[t].owner;
        if (before === after) continue;
        // origem da animação: setor da disputa vencida, se houver
        const d = game.state.disputes.find((x) => x.target === t && x.status === 'attacker_won');
        const sec = d ? game.map.sectorById.get(d.sectorId) : undefined;
        const info = game.map.territories[t];
        this.flips.push({
          t, start: now,
          from: this.colorOf(before, true), to: this.colorOf(after, true),
          fromStyle: before >= 0 ? game.state.players[before].style : -1,
          ox: sec ? sec.mx : info.lx, oy: sec ? sec.my : info.ly,
        });
      }
    }
    this.ownerSig = sig;
    this.owners = Int16Array.from(terr.map((x) => x.owner));
    this.groupPaths.clear();
    game.map.territories.forEach((info, i) => {
      const key = info.playable ? terr[i].owner : -2;
      let p = this.groupPaths.get(key);
      if (!p) { p = new Path2D(); this.groupPaths.set(key, p); }
      p.addPath(this.paths[i]);
    });
    const fr = new Path2D();
    for (const sec of game.map.sectors) {
      if (sec.kind !== 'land') continue;
      if (terr[sec.a].owner === terr[sec.b].owner) continue;
      const p = sec.pts;
      fr.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) fr.lineTo(p[i], p[i + 1]);
    }
    this.frontier = fr;
    this.dirty = true;
  }

  private tessUnits(sc = this.scale): number {
    // tamanho da tessela em unidades do mapa, em degraus de potência de 2,
    // para a textura acompanhar o mapa dentro de cada nível de zoom
    const target = 9 / sc;
    return Math.pow(2, Math.round(Math.log2(target)));
  }

  /** Desenha se for preciso; devolve se desenhou. */
  private frame(): boolean {
    const now = performance.now();
    if (this.fly) {
      const k = Math.min(1, (now - this.fly.start) / this.fly.dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const [x0, y0, s0] = this.fly.from, [x1, y1, s1] = this.fly.to;
      this.cx = x0 + (x1 - x0) * e;
      this.cy = y0 + (y1 - y0) * e;
      this.scale = Math.exp(Math.log(s0) + (Math.log(s1) - Math.log(s0)) * e);
      this.moved();
      if (k >= 1) this.fly = null;
    }
    if (!this.game) {
      const g = this.g;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#0E2B31';
      g.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return false;
    }
    this.syncOwners();
    const t = this.timeFn();
    if (!this.dirty && !this.flips.length) {
      const since = now - this.lastDraw;
      if (this.anim) {
        // animação de ambiente: ~30 quadros por segundo
        if (since < PERF.ambientMs) return false;
      } else {
        // só o relógio do jogo andou (números e barras): ~10 por segundo
        if (t === this.lastT || since < PERF.idleMs) return false;
      }
    }
    this.lastT = t;
    this.lastDraw = now;
    this.draw(now);
    reportFrame(performance.now() - now);
    return true;
  }

  private lastT = -1;
  private lastDraw = 0;

  /** Força um redesenho no próximo quadro. */
  invalidate(): void {
    this.dirty = true;
    this.wake();
  }

  private draw(now: number): void {
    const g = this.g;
    const dpr = this.dpr;
    const sc = this.scale;
    const T = this.tessUnits();
    const interacting = now - this.lastMove < 160;
    const tNow = this.timeFn();
    this.anim = false;

    // 1) mar, fileiras ao longo da costa e moldura, e 2–6) a terra por cima:
    // duas camadas em cache, maiores que a tela. Arrastar e dar zoom só
    // reposicionam a imagem; ela é refeita quando a borda aparece, quando o
    // zoom passa de um limite ou quando a câmera para em outra escala.
    if (this.cacheStale(interacting)) {
      this.cacheView = { cx: this.cx, cy: this.cy, sc, low: interacting };
      this.drawSeaLayer(interacting || PERF.lite);
      this.landDirty = 'all';
      this.maskValid = false;
      this.paintVer = -1;
    }
    if (this.landDirty) {
      this.drawLandLayer(this.landDirty === 'all' ? null : this.landDirty);
      this.landDirty = null;
      this.compValid = false;
    }
    const cv = this.cacheView!;
    const k = sc / cv.sc;
    const cw = this.landCache.width, ch = this.landCache.height;
    let dx = (this.w / 2 + (cv.cx - this.cx) * sc) * dpr - (cw / 2) * k;
    let dy = (this.h / 2 + (cv.cy - this.cy) * sc) * dpr - (ch / 2) * k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    // tinta do PaintWar: já multiplicada sobre o mosaico, que continua aparecendo
    let base = this.landCache;
    if (this.layer) {
      this.updatePaintCache();
      base = this.compCache;
      if (this.layer.animating()) this.anim = true;
    }
    if (k === 1) {
      // sem reamostrar: a imagem cai inteira em pixels do aparelho
      dx = Math.round(dx);
      dy = Math.round(dy);
      g.drawImage(base, dx, dy);
    } else {
      g.imageSmoothingQuality = 'low';
      g.drawImage(base, dx, dy, cw * k, ch * k);
    }

    // transformação do mapa
    const ox = (this.w / 2 - this.cx * sc) * dpr;
    const oy = (this.h / 2 - this.cy * sc) * dpr;
    g.setTransform(sc * dpr, 0, 0, sc * dpr, ox, oy);
    const px = 1 / sc; // um pixel CSS em unidades do mapa

    if (this.layer) {
      this.layer.drawMap(g, px, now);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.layer.drawScreen(g, now);
      this.dirty = false;
      return;
    }
    // 4) troca de dono: a cor antiga recua enquanto as tesselas novas são assentadas
    this.drawFlips(now, px, T);
    // 7) rotas comerciais
    this.drawRoutes(px, now);
    // 8) destaques de seleção e modos
    this.drawHighlights(now, px);
    // 9) disputas e transferências
    this.drawDisputes(px, tNow, now);
    this.drawTransfers(px, tNow);

    // 10) rótulos e ícones em coordenadas de tela
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawLabels();
    this.dirty = false;
  }

  /**
   * Leva a tinta nova para a terra em cache: amplia a imagem da grade, recorta
   * pela costa e multiplica sobre o mosaico, só no trecho que mudou.
   */
  private updatePaintCache(): void {
    const src = this.layer?.source();
    const c = this.paintCache;
    if (!this.maskValid && this.landAll) {
      const m = this.landMask.getContext('2d')!;
      m.setTransform(1, 0, 0, 1, 0, 0);
      m.clearRect(0, 0, c.width, c.height);
      this.cacheTransform(m);
      m.fillStyle = '#fff';
      m.fill(this.landAll, 'nonzero');
      this.maskValid = true;
      this.compValid = false;
    }
    if (!src) return;
    const W = c.width, H = c.height;
    let rect: [number, number, number, number];
    if (!this.compValid || this.paintVer < 0 || (src.version !== this.paintVer && !src.dirty)) rect = [0, 0, W, H];
    else if (src.version === this.paintVer || !src.dirty) return;
    else {
      // trecho da imagem da grade em pixels das camadas em cache
      const cv = this.cacheView!;
      const f = cv.sc * this.dpr;
      const ox = W / 2 - cv.cx * f, oy = H / 2 - cv.cy * f;
      const u = src.cell * f;
      const [x0, y0, x1, y1] = src.dirty;
      const pad = u + 2;
      const rx = Math.max(0, Math.floor(x0 * u + ox - pad)), ry = Math.max(0, Math.floor(y0 * u + oy - pad));
      const rx1 = Math.min(W, Math.ceil((x1 + 1) * u + ox + pad)), ry1 = Math.min(H, Math.ceil((y1 + 1) * u + oy + pad));
      rect = [rx, ry, rx1 - rx, ry1 - ry];
    }
    this.paintVer = src.version;
    this.compValid = true;
    this.layer!.taken();
    if (rect[2] <= 0 || rect[3] <= 0) return;
    const g = c.getContext('2d')!;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.beginPath();
    g.rect(rect[0], rect[1], rect[2], rect[3]);
    g.clip();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#fff';
    g.fillRect(rect[0], rect[1], rect[2], rect[3]);
    this.cacheTransform(g);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = PERF.lite ? 'low' : 'medium';
    g.drawImage(src.canvas, 0, 0, src.canvas.width * src.cell, src.canvas.height * src.cell);
    // fora da terra jogável a tinta não pinta (branco não muda nada no multiply)
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(this.landMask, 0, 0);
    g.globalCompositeOperation = 'destination-over';
    g.fillRect(rect[0], rect[1], rect[2], rect[3]);
    g.restore();
    // mosaico × tinta no mesmo trecho
    const k = this.compCache.getContext('2d')!;
    k.save();
    k.setTransform(1, 0, 0, 1, 0, 0);
    k.beginPath();
    k.rect(rect[0], rect[1], rect[2], rect[3]);
    k.clip();
    k.globalCompositeOperation = 'copy';
    k.drawImage(this.landCache, 0, 0);
    k.globalCompositeOperation = 'multiply';
    k.drawImage(c, 0, 0);
    k.restore();
  }

  /** As camadas em cache precisam ser refeitas para a vista atual? */
  private cacheStale(interacting: boolean): boolean {
    const cv = this.cacheView;
    if (!cv) return true;
    const k = this.scale / cv.sc;
    if (k !== 1 && !interacting) return true; // parou noutra escala: refaz nítido
    if (cv.low && !interacting) return true; // feito às pressas durante um gesto
    if (k < 0.5 || k > 2) return true;
    // a tela ainda cabe dentro da imagem?
    const hw = (this.w * (1 + 2 * CACHE_PAD)) / 2 / cv.sc, hh = (this.h * (1 + 2 * CACHE_PAD)) / 2 / cv.sc;
    const vw = this.w / 2 / this.scale, vh = this.h / 2 / this.scale;
    return Math.abs(this.cx - cv.cx) + vw > hw || Math.abs(this.cy - cv.cy) + vh > hh;
  }

  /** Transformação de unidades do mapa para pixels das camadas em cache. */
  private cacheTransform(g: CanvasRenderingContext2D): void {
    const cv = this.cacheView!;
    const f = cv.sc * this.dpr;
    g.setTransform(f, 0, 0, f, this.seaCache.width / 2 - cv.cx * f, this.seaCache.height / 2 - cv.cy * f);
  }

  private drawLandLayer(rect: [number, number, number, number] | null): void {
    const game = this.game!;
    const s = game.state;
    const g = this.landCache.getContext('2d')!;
    const sc = this.cacheView!.sc;
    const T = this.tessUnits(sc);
    const px = 1 / sc;
    g.save();
    if (rect) {
      // só o trecho que mudou de dono (com folga para os contornos)
      this.cacheTransform(g);
      const m = 4 * px;
      g.beginPath();
      g.rect(rect[0] - m, rect[1] - m, rect[2] - rect[0] + 2 * m, rect[3] - rect[1] + 2 * m);
      g.clip();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.seaCache, 0, 0);
    this.cacheTransform(g);
    // 2) preenchimento por dono
    for (const [owner, path] of this.groupPaths) {
      g.fillStyle = owner === -2 ? INERT : owner < 0 ? NEUTRAL : this.colorOf(owner, true);
      g.fill(path, 'evenodd');
    }
    // 3) padrões das facções (nunca só cor)
    const patScale = T / TESS;
    const m = new DOMMatrix().scale(patScale);
    for (const [owner, path] of this.groupPaths) {
      if (owner < 0) continue;
      const pat = this.patterns.get(s.players[owner].style);
      if (!pat) continue;
      pat.setTransform(m);
      g.fillStyle = pat;
      g.fill(path, 'evenodd');
    }
    // 5) película de tesselas sobre toda a terra
    if (this.overlay && this.landAll) {
      this.overlay.setTransform(m);
      g.fillStyle = this.overlay;
      g.fill(this.landAll, 'nonzero');
    }
    // 6) contornos: limites internos finos, fronteiras entre donos fortes
    if (this.edges) {
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(22, 16, 11, 0.55)';
      g.lineWidth = 0.9 * px;
      g.stroke(this.edges);
    }
    if (this.frontier) {
      g.strokeStyle = 'rgba(14, 10, 7, 0.9)';
      g.lineWidth = 2.4 * px;
      g.lineCap = 'round';
      g.stroke(this.frontier);
    }
    g.restore();
  }

  private drawSeaLayer(lowQuality: boolean): void {
    const game = this.game!;
    const map = game.map;
    const c = this.seaCache;
    const g = c.getContext('2d')!;
    const sc = this.cacheView!.sc;
    const T = this.tessUnits(sc);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#231D18';
    g.fillRect(0, 0, c.width, c.height);
    this.cacheTransform(g);
    const px = 1 / sc;
    const W = map.width, H = map.height;
    // painel do mosaico: o mar ocupa o contorno da projeção
    const panel = this.panel!;
    const mtx = new DOMMatrix().scale(T / TESS);
    if (this.sea) {
      this.sea.setTransform(mtx);
      g.fillStyle = this.sea;
    } else g.fillStyle = '#18454D';
    g.fill(panel);
    // fileiras de tesselas acompanhando a costa (andamento)
    if (this.coast) {
      g.save();
      g.clip(panel);
      g.lineJoin = 'round';
      g.lineCap = 'butt';
      const rows = lowQuality ? 2 : 4;
      for (let k = rows; k >= 1; k--) {
        g.lineWidth = T * 2 * k * 1.05;
        g.strokeStyle = k % 2 ? '#2A6E72' : '#1A4D55';
        if (!lowQuality) g.setLineDash([T * 0.82, T * 0.18]);
        g.stroke(this.coast!);
      }
      g.setLineDash([]);
      g.lineWidth = T * 0.5;
      g.strokeStyle = '#4F9B95';
      g.stroke(this.coast!);
      g.restore();
    }
    // faixa de tesselas em volta do painel: fileiras que seguem o contorno,
    // com rejunte entre elas (escura, ouro, ouro, escura, de dentro para fora)
    g.save();
    const outside = new Path2D();
    outside.rect(-W, -H, W * 3, H * 3);
    outside.addPath(panel);
    g.clip(outside, 'evenodd');
    g.lineJoin = 'round';
    const rows = ['#2A231D', '#C9A24A', '#B48C3C', '#2A231D'];
    const grout = Math.max(px * 0.8, T * 0.16);
    for (let i = rows.length - 1; i >= 0; i--) {
      const outer = (i + 1) * T;
      g.setLineDash([]);
      g.strokeStyle = INK;
      g.lineWidth = outer * 2 + (i === rows.length - 1 ? grout * 2 : 0);
      g.stroke(panel);
      g.strokeStyle = rows[i];
      g.lineWidth = (outer - grout) * 2;
      if (!lowQuality) {
        g.setLineDash([T * 0.84, T * 0.16]);
        g.lineDashOffset = i * T * 0.5;
      }
      g.stroke(panel);
      // a cada três tesselas, uma mais clara: a faixa não fica chapada
      if (!lowQuality && i > 0 && i < rows.length - 1) {
        g.setLineDash([T * 0.84, T * 2.16]);
        g.strokeStyle = 'rgba(255, 238, 190, 0.22)';
        g.stroke(panel);
      }
    }
    g.restore();
    g.setLineDash([]);
    g.lineDashOffset = 0;
  }

  private drawFlips(now: number, px: number, T: number): void {
    const g = this.g;
    const DUR = 950;
    this.flips = this.flips.filter((f) => now - f.start < DUR);
    if (!this.flips.length) return;
    const m = new DOMMatrix().scale(T / TESS);
    for (const f of this.flips) {
      const info = this.game!.map.territories[f.t];
      const k = (now - f.start) / DUR;
      const [x0, y0, x1, y1] = info.bbox;
      const maxR = Math.hypot(Math.max(f.ox - x0, x1 - f.ox), Math.max(f.oy - y0, y1 - f.oy));
      const r = Math.max(0.01, maxR * easeOut(k));
      g.save();
      g.clip(this.paths[f.t], 'evenodd');
      // o que ainda não foi assentado mantém a cor (e o padrão) do dono anterior
      const rest = new Path2D();
      rest.rect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
      rest.moveTo(f.ox + r, f.oy);
      rest.arc(f.ox, f.oy, r, 0, Math.PI * 2);
      g.fillStyle = f.from;
      g.fill(rest, 'evenodd');
      const pat = f.fromStyle >= 0 ? this.patterns.get(f.fromStyle) : undefined;
      if (pat) { pat.setTransform(m); g.fillStyle = pat; g.fill(rest, 'evenodd'); }
      if (this.overlay) { this.overlay.setTransform(m); g.fillStyle = this.overlay; g.fill(rest, 'evenodd'); }
      // anel de tesselas sendo assentadas na frente da onda
      const step = T;
      const band = T * 3;
      g.fillStyle = f.to;
      const gx0 = Math.floor((f.ox - r - band) / step), gx1 = Math.ceil((f.ox + r + band) / step);
      const gy0 = Math.floor((f.oy - r - band) / step), gy1 = Math.ceil((f.oy + r + band) / step);
      if ((gx1 - gx0) * (gy1 - gy0) < 60000) {
        g.globalAlpha = 0.9;
        for (let gy = gy0; gy <= gy1; gy++) {
          for (let gx = gx0; gx <= gx1; gx++) {
            const cx = gx * step + step / 2, cy = gy * step + step / 2;
            const d = Math.hypot(cx - f.ox, cy - f.oy);
            if (d < r || d > r + band) continue;
            const h = hash2(gx, gy);
            if (h > 1 - (r + band - d) / band) continue;
            const sz = step * (0.55 + 0.3 * h);
            g.fillRect(cx - sz / 2, cy - sz / 2, sz, sz);
          }
        }
        g.globalAlpha = 1;
      }
      g.restore();
      g.strokeStyle = 'rgba(22, 16, 11, 0.55)';
      g.lineWidth = 0.9 * px;
      g.stroke(this.paths[f.t]);
      this.dirty = true;
    }
  }

  private drawRoutes(px: number, now: number): void {
    const game = this.game!;
    const g = this.g;
    for (const r of game.state.tradeRoutes) {
      const p = r.path;
      if (p.length < 4) continue;
      g.beginPath();
      g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(14,10,7,0.65)';
      g.lineWidth = 4 * px;
      g.setLineDash([]);
      g.stroke();
      const owner = game.state.players[r.ownerA];
      g.strokeStyle = r.status === 'active' ? '#F1E2B8' : '#C75B4A';
      g.lineWidth = 2 * px;
      g.setLineDash([3 * px, 5 * px]);
      g.lineDashOffset = r.status === 'active' && !this.ui.reducedMotion ? (-now / 90) * px : 0;
      g.stroke();
      g.setLineDash([]);
      void owner;
    }
    if (game.state.tradeRoutes.length && !this.ui.reducedMotion) this.anim = true;
  }

  private outline(t: number, color: string, width: number, px: number, dark = true): void {
    const g = this.g;
    if (dark) {
      g.strokeStyle = 'rgba(10,7,5,0.85)';
      g.lineWidth = (width + 2.5) * px;
      g.stroke(this.paths[t]);
    }
    g.strokeStyle = color;
    g.lineWidth = width * px;
    g.stroke(this.paths[t]);
  }

  private drawHighlights(now: number, px: number): void {
    const game = this.game!;
    const g = this.g;
    const ui = this.ui;
    g.lineJoin = 'round';
    const pulse = this.ui.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin(now / 260);
    if (ui.mode === 'trade' && ui.tradeFrom >= 0) {
      // destinos possíveis: entrepostos próprios ou de aliados
      for (const t of game.map.playable) {
        if (t === ui.tradeFrom) continue;
        const o = game.state.terr[t].owner;
        if (o < 0 || !isEntrepot(game, t)) continue;
        if (o !== this.human && !game.state.alliances.some((a) => a.status === 'active' && a.members.includes(o) && a.members.includes(this.human))) continue;
        this.outline(t, `rgba(241, 226, 184, ${0.6 * pulse})`, 2.5, px);
      }
      this.outline(ui.tradeFrom, GOLD, 3, px);
    }
    if (this.hoverT >= 0 && this.hoverT !== ui.selected && game.map.territories[this.hoverT].playable) {
      this.outline(this.hoverT, 'rgba(255, 248, 230, 0.9)', 1.6, px, false);
    }
    if (ui.selected >= 0) {
      g.globalAlpha = pulse;
      this.outline(ui.selected, GOLD, 3, px);
      g.globalAlpha = 1;
      this.anim = true;
    }
    if (ui.mode === 'dispute' && ui.disputeTarget >= 0) {
      const t = ui.disputeTarget;
      this.outline(t, '#F4D27A', 2.2, px);
      const secs = this.targetSectors();
      for (const sec of secs) {
        const usable = sectorUsable(game, this.human, sec, t) === '';
        const chosen = sec.id === ui.sectorId;
        g.beginPath();
        const p = sec.pts;
        g.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
        g.lineCap = 'round';
        g.setLineDash(usable ? [] : [4 * px, 4 * px]);
        g.strokeStyle = 'rgba(10,7,5,0.9)';
        g.lineWidth = (chosen ? 10 : 7) * px;
        g.stroke();
        g.strokeStyle = usable ? (chosen ? '#FFF1C4' : GOLD) : '#9A9184';
        g.lineWidth = (chosen ? 6 : 4) * px;
        g.stroke();
        g.setLineDash([]);
      }
      // seta do setor escolhido para dentro do alvo
      const sec = game.map.sectorById.get(ui.sectorId);
      if (sec) {
        const from = game.map.territories[otherSide(sec, t)];
        const to = game.map.territories[t];
        this.arrow(from.lx, from.ly, sec.mx, sec.my, to.lx, to.ly, FACTION_STYLES[game.state.players[this.human].style].fill, px, [6 * px, 4 * px]);
      }
      this.anim = true;
    }
  }

  /** Seta abstrata (chevron) de a → b passando por m. */
  private arrow(ax: number, ay: number, mx: number, my: number, bx: number, by: number, color: string, px: number, dash: number[] = []): void {
    const g = this.g;
    // termina antes do rótulo do alvo
    const ex = mx + (bx - mx) * 0.55, ey = my + (by - my) * 0.55;
    g.beginPath();
    g.moveTo(ax, ay);
    g.quadraticCurveTo(mx, my, ex, ey);
    g.lineCap = 'round';
    g.setLineDash([]);
    g.strokeStyle = 'rgba(10,7,5,0.85)';
    g.lineWidth = 7 * px;
    g.stroke();
    g.setLineDash(dash);
    g.strokeStyle = color;
    g.lineWidth = 4 * px;
    g.stroke();
    g.setLineDash([]);
    const ang = Math.atan2(ey - my, ex - mx);
    const L = 14 * px;
    g.beginPath();
    g.moveTo(ex + Math.cos(ang) * L * 0.6, ey + Math.sin(ang) * L * 0.6);
    g.lineTo(ex + Math.cos(ang + 2.4) * L, ey + Math.sin(ang + 2.4) * L);
    g.lineTo(ex + Math.cos(ang) * L * -0.15, ey + Math.sin(ang) * L * -0.15);
    g.lineTo(ex + Math.cos(ang - 2.4) * L, ey + Math.sin(ang - 2.4) * L);
    g.closePath();
    g.fillStyle = color;
    g.strokeStyle = 'rgba(10,7,5,0.9)';
    g.lineWidth = 2 * px;
    g.stroke();
    g.fill();
  }

  private drawDisputes(px: number, tNow: number, now: number): void {
    const game = this.game!;
    const s = game.state;
    for (const d of s.disputes) {
      if (d.status !== 'active' && d.status !== 'preparing') continue;
      const sec = game.map.sectorById.get(d.sectorId);
      if (!sec) continue;
      const from = game.map.territories[d.from], to = game.map.territories[d.target];
      const color = FACTION_STYLES[s.players[d.attacker].style].fill;
      this.arrow(from.lx, from.ly, sec.mx, sec.my, to.lx, to.ly, color, px, d.status === 'preparing' ? [5 * px, 5 * px] : []);
    }
    void tNow;
    void now;
  }

  private markerAt(id: string, path: number[], f: number): [number, number, number] {
    let geo = this.markerGeom.get(id);
    if (!geo) {
      const len: number[] = [0];
      let total = 0;
      for (let i = 2; i < path.length; i += 2) {
        total += Math.hypot(path[i] - path[i - 2], path[i + 1] - path[i - 1]);
        len.push(total);
      }
      geo = { len, total };
      this.markerGeom.set(id, geo);
    }
    const target = geo.total * Math.min(1, Math.max(0, f));
    for (let k = 1; k < geo.len.length; k++) {
      if (geo.len[k] >= target) {
        const seg = geo.len[k] - geo.len[k - 1] || 1;
        const u = (target - geo.len[k - 1]) / seg;
        const i = k * 2;
        const x = path[i - 2] + (path[i] - path[i - 2]) * u;
        const y = path[i - 1] + (path[i + 1] - path[i - 1]) * u;
        return [x, y, Math.atan2(path[i + 1] - path[i - 1], path[i] - path[i - 2])];
      }
    }
    return [path[path.length - 2], path[path.length - 1], 0];
  }

  private drawTransfers(px: number, tNow: number): void {
    const game = this.game!;
    const g = this.g;
    let any = false;
    for (const tr of game.state.transfers) {
      if (tr.status !== 'moving' || tr.path.length < 4) continue;
      any = true;
      const f = (tNow - tr.departS) / Math.max(0.01, tr.arriveS - tr.departS);
      const st = FACTION_STYLES[game.state.players[tr.owner].style];
      for (let k = 3; k >= 0; k--) {
        const [x, y, ang] = this.markerAt(tr.id, tr.path, f - k * 0.025);
        const size = (k === 0 ? 9 : 6 - k) * px;
        g.save();
        g.translate(x, y);
        g.rotate(ang + Math.PI / 4);
        g.globalAlpha = k === 0 ? 1 : 0.55 - k * 0.12;
        if (tr.kind === 'funds' || tr.kind === 'ally_funds') {
          g.beginPath();
          g.arc(0, 0, size * 0.55, 0, Math.PI * 2);
          g.fillStyle = '#E8C25A';
          g.fill();
          g.strokeStyle = INK;
          g.lineWidth = 1.5 * px;
          g.stroke();
        } else {
          g.fillStyle = st.fill;
          g.strokeStyle = INK;
          g.lineWidth = 1.5 * px;
          g.fillRect(-size / 2, -size / 2, size, size);
          g.strokeRect(-size / 2, -size / 2, size, size);
        }
        g.restore();
      }
    }
    if (any) this.anim = true;
  }

  private measure(text: string, font: string): number {
    const key = `${font}|${text}`;
    let w = this.textW.get(key);
    if (w === undefined) {
      this.g.font = font;
      w = this.g.measureText(text).width;
      this.textW.set(key, w);
    }
    return w;
  }

  private drawLabels(): void {
    const game = this.game!;
    const g = this.g;
    const map = game.map;
    const s = game.state;
    const sc = this.scale;
    const [vx0, vy0, vx1, vy1] = this.viewBox();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const tessPx = Math.max(1.6, Math.min(3.2, sc * map.width * 0.00022));
    // países quando o zoom está afastado (mapas grandes)
    const zoomedOut = sc * map.width < this.w * 1.6;
    if (this.ui.showLabels && zoomedOut && map.playable.length > 120) {
      for (const c of map.countries) {
        const [x, y, r] = c.label;
        const rr = r * sc;
        if (rr < 18 || x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
        const size = Math.min(18, Math.max(10, rr * 0.26));
        const font = `600 ${size.toFixed(0)}px "Alegreya Sans", sans-serif`;
        if (this.measure(c.name, font) > rr * 2.6) continue;
        const [sx, sy] = this.toScreen(x, y);
        g.font = font;
        g.strokeStyle = 'rgba(20,14,10,0.55)';
        g.lineWidth = 3;
        g.strokeText(c.name, sx, sy);
        g.fillStyle = '#FBF3E2';
        g.fillText(c.name, sx, sy);
      }
    }
    for (const t of map.playable) {
      const info = map.territories[t];
      const st = s.terr[t];
      const rr = info.lr * sc;
      if (info.lx < vx0 - 50 || info.lx > vx1 + 50 || info.ly < vy0 - 50 || info.ly > vy1 + 50) continue;
      const [sx, sy] = this.toScreen(info.lx, info.ly);
      let y = sy;
      if (st.capital && st.owner >= 0) {
        const style = FACTION_STYLES[s.players[st.owner].style];
        if (this.ui.mode === 'menu') {
          // no fundo do menu, cada capital ganha uma bandeirinha de tesselas
          drawFlag(g, sx, sy, Math.max(4.6, Math.min(6.5, tessPx * 2.4)), style);
          continue;
        }
        const k = Math.max(2.2, tessPx * 1.1);
        drawGlyph(g, 'capital', sx, sy - k * 6, k, '#F2CF6B', style.fill, 'rgba(20,14,10,0.85)');
      }
      if (this.ui.showLabels && !(zoomedOut && map.playable.length > 120) && rr >= 13) {
        const size = Math.min(17, Math.max(10, rr * 0.3));
        const font = `600 ${size.toFixed(0)}px "Alegreya Sans", sans-serif`;
        const w = this.measure(info.name, font);
        if (w <= rr * 2.8) {
          g.font = font;
          const light = st.owner < 0;
          g.strokeStyle = light ? 'rgba(246,239,224,0.85)' : 'rgba(18,12,8,0.7)';
          g.lineWidth = 3;
          g.strokeText(info.name, sx, y);
          g.fillStyle = light ? '#2A2119' : '#FFF8EA';
          g.fillText(info.name, sx, y);
          y += size * 0.9;
        }
      }
      // construções (zoom próximo)
      if (rr >= 34) {
        const list = BUILD_ORDER.filter((b) => st.buildings[b]);
        if (list.length) {
          const t2 = Math.max(1.7, Math.min(2.6, rr / 22));
          const step = t2 * 9;
          let x = sx - ((list.length - 1) * step) / 2;
          for (const b of list) {
            const slot = st.buildings[b]!;
            const building = slot.level === 0;
            drawGlyph(g, b as GlyphId, x, y + step * 0.75, t2, building ? '#B9AE98' : '#F4E7C8', '#E0B44E');
            if (slot.work) {
              const k = slot.work.elapsed / slot.work.duration;
              g.beginPath();
              g.arc(x, y + step * 0.75, t2 * 5.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
              g.strokeStyle = '#F2CF6B';
              g.lineWidth = 2;
              g.stroke();
              this.anim = true;
            }
            for (let lv = 0; lv < slot.level; lv++) {
              g.fillStyle = '#F2CF6B';
              g.fillRect(x - t2 * 3 + lv * t2 * 2.4, y + step * 0.75 + t2 * 4.6, t2 * 1.6, t2 * 1.6);
            }
            x += step;
          }
        }
      }
    }
    // disputas: uma fileira de sete tesselas no setor. Em preparação, elas
    // se acendem com a cor de quem ataca conforme a força chega; depois,
    // mostram a parte de cada lado (atacante à esquerda, defensor à direita).
    const N = 7, Q = 6, G = 1.5;
    for (const d of s.disputes) {
      if (d.status !== 'active' && d.status !== 'preparing') continue;
      const sec = map.sectorById.get(d.sectorId);
      if (!sec) continue;
      const [sx, sy] = this.toScreen(sec.mx, sec.my);
      if (sx < -60 || sy < -60 || sx > this.w + 60 || sy > this.h + 60) continue;
      const att = FACTION_STYLES[s.players[d.attacker].style].fill;
      const def = d.defender >= 0 ? FACTION_STYLES[s.players[d.defender].style].fill : NEUTRAL;
      const W = N * Q + (N - 1) * G;
      const x0 = sx - W / 2 + 7, y0 = sy - 24;
      g.fillStyle = 'rgba(14,10,7,0.9)';
      g.fillRect(x0 - 16, y0 - 2.5, W + 18.5, Q + 5);
      drawGlyph(g, 'disputa', x0 - 8.5, y0 + Q / 2, 1.2, '#F2CF6B', '#F2CF6B');
      let lit: number;
      let colorB: string;
      if (d.status === 'active') {
        const a = Math.max(0, d.attack), b = Math.max(0, d.defense);
        lit = Math.round((a + b > 0 ? a / (a + b) : 0.5) * N);
        colorB = def;
      } else {
        const tNow = this.timeFn();
        lit = Math.floor(Math.min(1, Math.max(0, 1 - (d.prepEndS - tNow) / Math.max(0.1, d.prepEndS - d.startS))) * N);
        colorB = '#5A5148';
        this.anim = true;
      }
      for (let i = 0; i < N; i++) {
        g.fillStyle = i < lit ? att : colorB;
        g.fillRect(x0 + i * (Q + G), y0, Q, Q);
      }
    }
    // badges dos setores no modo de disputa
    if (this.ui.mode === 'dispute' && this.ui.disputeTarget >= 0) {
      const secs = this.targetSectors();
      secs.forEach((sec, i) => {
        const [sx, sy] = this.toScreen(sec.mx, sec.my);
        const chosen = sec.id === this.ui.sectorId;
        const label = ROMAN[i + 1] ?? String(i + 1);
        g.font = `700 ${chosen ? 15 : 13}px "Alegreya Sans", sans-serif`;
        const w = Math.max(22, g.measureText(label).width + 12);
        g.fillStyle = 'rgba(14,10,7,0.92)';
        g.fillRect(sx - w / 2 - 2, sy - 13, w + 4, 26);
        g.fillStyle = chosen ? '#FFF1C4' : sectorUsable(game, this.human, sec, this.ui.disputeTarget) ? '#9A9184' : GOLD;
        g.fillRect(sx - w / 2, sy - 11, w, 22);
        g.fillStyle = INK;
        g.fillText(label, sx, sy + 1);
      });
    }
  }

  // ------------------------------------------------------------ minimapa

  renderMinimap(c: HTMLCanvasElement): void {
    const game = this.game;
    const g = c.getContext('2d');
    if (!game || !g) return;
    const map = game.map;
    const W = c.width, H = c.height;
    const k = Math.min(W / map.width, H / map.height);
    const ox = (W - map.width * k) / 2, oy = (H - map.height * k) / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#231D18';
    g.fillRect(0, 0, W, H);
    g.setTransform(k, 0, 0, k, ox, oy);
    g.fillStyle = '#18454D';
    if (this.panel) g.fill(this.panel);
    g.strokeStyle = '#C9A24A';
    g.lineWidth = 1.5 / k;
    if (this.panel) g.stroke(this.panel);
    for (const [owner, path] of this.groupPaths) {
      g.fillStyle = owner === -2 ? INERT : owner < 0 ? NEUTRAL : this.colorOf(owner, true);
      g.fill(path, 'evenodd');
    }
    const [x0, y0, x1, y1] = this.viewBox();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.strokeStyle = '#FFF4D6';
    g.lineWidth = 1.5;
    g.strokeRect(ox + x0 * k, oy + y0 * k, (x1 - x0) * k, (y1 - y0) * k);
  }

  minimapToMap(c: HTMLCanvasElement, x: number, y: number): [number, number] {
    const map = this.game!.map;
    const k = Math.min(c.width / map.width, c.height / map.height);
    const ox = (c.width - map.width * k) / 2, oy = (c.height - map.height * k) / 2;
    return [(x - ox) / k, (y - oy) / k];
  }

  get neutralInk(): string {
    return NEUTRAL_INK;
  }
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function easeOut(k: number): number {
  return 1 - Math.pow(1 - k, 2.2);
}

function hash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function distSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Separa as bordas dos polígonos em costa (trecho usado por um só
 *  território) e limites internos (usado por dois), cada trecho uma vez, e
 *  emenda os segmentos em linhas contínuas para o tracejado não reiniciar. */
function splitEdges(polys: number[][][]): { coast: Path2D; inner: Path2D } {
  const seen = new Map<string, number>();
  const segs: number[] = []; // x1,y1,x2,y2
  for (const rings of polys) {
    for (const r of rings) {
      const n = r.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const x1 = r[2 * i], y1 = r[2 * i + 1], x2 = r[2 * j], y2 = r[2 * j + 1];
        if (x1 === x2 && y1 === y2) continue;
        const k = x1 < x2 || (x1 === x2 && y1 < y2) ? `${x1},${y1},${x2},${y2}` : `${x2},${y2},${x1},${y1}`;
        const prev = seen.get(k);
        if (prev === undefined) { seen.set(k, segs.length); segs.push(x1, y1, x2, y2); }
        else seen.set(k, -1 - prev); // compartilhado
      }
    }
  }
  const coastIdx: number[] = [], innerIdx: number[] = [];
  for (const v of seen.values()) { if (v >= 0) coastIdx.push(v); else innerIdx.push(-1 - v); }
  return { coast: chain(segs, coastIdx), inner: chain(segs, innerIdx) };
}

function chain(segs: number[], idx: number[]): Path2D {
  const path = new Path2D();
  const at = new Map<string, number[]>();
  const key = (x: number, y: number) => `${x},${y}`;
  for (const s of idx) {
    for (const e of [0, 2]) {
      const k = key(segs[s + e], segs[s + e + 1]);
      const l = at.get(k);
      if (l) l.push(s); else at.set(k, [s]);
    }
  }
  const used = new Set<number>();
  const next = (x: number, y: number): [number, number] | null => {
    const l = at.get(key(x, y));
    if (!l) return null;
    for (const s of l) {
      if (used.has(s)) continue;
      used.add(s);
      return segs[s] === x && segs[s + 1] === y ? [segs[s + 2], segs[s + 3]] : [segs[s], segs[s + 1]];
    }
    return null;
  };
  for (const s of idx) {
    if (used.has(s)) continue;
    used.add(s);
    const fwd: number[] = [segs[s + 2], segs[s + 3]];
    for (let p = next(segs[s + 2], segs[s + 3]); p; p = next(p[0], p[1])) fwd.push(p[0], p[1]);
    const back: number[] = [];
    for (let p = next(segs[s], segs[s + 1]); p; p = next(p[0], p[1])) back.push(p[0], p[1]);
    // começa pela ponta de trás
    let x0 = segs[s], y0 = segs[s + 1];
    if (back.length) { x0 = back[back.length - 2]; y0 = back[back.length - 1]; }
    path.moveTo(x0, y0);
    for (let i = back.length - 4; i >= 0; i -= 2) path.lineTo(back[i], back[i + 1]);
    if (back.length) path.lineTo(segs[s], segs[s + 1]);
    for (let i = 0; i < fwd.length; i += 2) path.lineTo(fwd[i], fwd[i + 1]);
  }
  return path;
}

/** Desenho das bandeiras: 5 × 3 tesselas, `#` no tom escuro da facção. */
const FLAG_MARKS: Record<FactionStyle['pattern'], string> = {
  liso: '...............',
  listras: '.....#####.....',
  pontos: '.......#.......',
  xadrez: '#.#.#.#.#.#.#.#',
  diagonal: '##.....#.....##',
  escamas: '..........#####',
  losangos: '..#...#.#...#..',
  ondas: '#.#.#.#.#......',
  cruzes: '.#...###...#...',
  tramas: '#...#.....#...#',
  anel: '.###..#.#..###.',
  degraus: '#....##...###..',
};
const FLAG_WAVE = [0, 0.18, 0.32, 0.22, 0.06];

/** Bandeira fincada em (sx, sy): mastro escuro, remate de ouro e pano de tesselas. */
function drawFlag(g: CanvasRenderingContext2D, sx: number, sy: number, k: number, style: FactionStyle): void {
  const poleH = k * 7.5;
  const top = sy - poleH;
  const gap = Math.max(0.6, k * 0.14);
  // sombra no chão
  g.fillStyle = 'rgba(20, 14, 10, 0.42)';
  g.beginPath();
  g.ellipse(sx, sy, k * 1.7, k * 0.6, 0, 0, Math.PI * 2);
  g.fill();
  // fundo escuro do pano (as juntas entre as tesselas)
  const x0 = sx + k * 0.25;
  // moldura clara: o pano se destaca mesmo sobre o território da mesma cor
  g.fillStyle = '#F3E7C9';
  for (let c = 0; c < 5; c++) {
    const y = top + k * 0.4 + FLAG_WAVE[c] * k;
    g.fillRect(x0 + c * k - gap * 1.6, y - gap * 1.6, k + gap * 3.2, k * 3 + gap * 3.2);
  }
  g.fillStyle = 'rgba(20, 14, 10, 0.9)';
  for (let c = 0; c < 5; c++) {
    const y = top + k * 0.4 + FLAG_WAVE[c] * k;
    g.fillRect(x0 + c * k - gap * 0.5, y - gap * 0.5, k + gap, k * 3 + gap);
  }
  const marks = FLAG_MARKS[style.pattern] ?? FLAG_MARKS.liso;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 5; c++) {
      const y = top + k * 0.4 + FLAG_WAVE[c] * k + r * k;
      g.fillStyle = marks[r * 5 + c] === '#' ? style.ink : style.fill;
      g.fillRect(x0 + c * k + gap * 0.5, y + gap * 0.5, k - gap, k - gap);
    }
  }
  // brilho discreto na borda de cima do pano
  g.fillStyle = 'rgba(255, 240, 210, 0.16)';
  for (let c = 0; c < 5; c++) g.fillRect(x0 + c * k + gap * 0.5, top + k * 0.4 + FLAG_WAVE[c] * k + gap * 0.5, k - gap, Math.max(0.6, k * 0.18));
  // mastro e remate
  g.fillStyle = '#1E1610';
  g.fillRect(sx - k * 0.3, top - k * 0.2, k * 0.55, poleH + k * 0.2);
  g.fillStyle = '#5A4330';
  g.fillRect(sx - k * 0.18, top, k * 0.2, poleH - k * 0.2);
  g.fillStyle = '#1E1610';
  g.fillRect(sx - k * 0.62, top - k * 1.05, k * 1.2, k * 1.0);
  g.fillStyle = '#E0B54E';
  g.fillRect(sx - k * 0.48, top - k * 0.92, k * 0.92, k * 0.74);
}