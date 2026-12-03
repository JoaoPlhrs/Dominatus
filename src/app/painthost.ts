// Quem roda uma partida de PaintWar: no próprio aparelho (sozinho) ou em
// rede (anfitrião e clientes, em net/paintnet.ts). A tela só fala com esta
// interface.
import { PERF } from './perf';
import { tickPaint } from '../game/paint/bots';
import { applyPaint, type PaintCommand, type PaintGame, type PaintResult } from '../game/paint/engine';
import { PAINT } from '../game/paint/rules';
import type { OnlineInfo, Speed } from './host';

export interface PaintHost {
  readonly kind: 'paint';
  game: PaintGame;
  /** facção deste aparelho */
  me: number;
  speed: Speed;
  paused: boolean;
  online: OnlineInfo | null;
  onNotice: ((text: string) => void) | null;
  /** o estado foi trocado inteiro (retrato novo): a tela refaz a camada */
  onReplace: (() => void) | null;
  start(): void;
  stop(): void;
  renderTime(): number;
  dispatch(cmd: PaintCommand): PaintResult;
  setSpeed(s: Speed): void;
  setPaused(p: boolean): void;
  subscribe: (fn: () => void) => () => void;
  getVersion: () => number;
  emit(): void;
}

export function isPaintHost(h: unknown): h is PaintHost {
  return !!h && (h as { kind?: string }).kind === 'paint';
}

export class LocalPaintHost implements PaintHost {
  readonly kind = 'paint' as const;
  game: PaintGame;
  me: number;
  speed: Speed = 1;
  paused = false;
  online: OnlineInfo | null = null;
  onNotice: ((text: string) => void) | null = null;
  onReplace: (() => void) | null = null;
  protected version = 0;
  protected acc = 0;
  protected maxSteps = 40;
  private last = 0;
  private raf = 0;
  private stopped = false;
  private lastEmit = 0;
  protected listeners = new Set<() => void>();

  constructor(game: PaintGame, me: number) {
    this.game = game;
    this.me = me;
  }

  start(): void {
    this.stopped = false;
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.stopped) return;
      const dt = Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      this.advance(dt);
      if (now - this.lastEmit > PERF.uiMs) {
        this.lastEmit = now;
        this.emit();
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
  }

  protected advance(realDt: number): void {
    const s = this.game.state;
    if (this.paused || s.phase !== 'running') { this.acc = 0; return; }
    this.acc += realDt * this.speed;
    let steps = 0;
    while (this.acc >= PAINT.dt && steps < this.maxSteps) {
      tickPaint(this.game);
      this.acc -= PAINT.dt;
      steps++;
    }
  }

  renderTime(): number {
    const s = this.game.state;
    if (this.paused || s.phase !== 'running') return s.timeS;
    return s.timeS + Math.min(this.acc, PAINT.dt);
  }

  dispatch(cmd: PaintCommand): PaintResult {
    const r = applyPaint(this.game, this.me, cmd);
    this.emit();
    return r;
  }

  setSpeed(s: Speed): void { this.speed = s; this.emit(); }
  setPaused(p: boolean): void { this.paused = p; this.emit(); }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  getVersion = (): number => this.version;

  emit(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }
}
