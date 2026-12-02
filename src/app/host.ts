// Executa o motor localmente com passo fixo, velocidade e pausa. A interface
// só envia comandos por aqui; um servidor autoritativo poderia ocupar o mesmo
// lugar no multijogador (mesmos comandos, mesmo estado serializável).
import { RULES } from '../game/config/rules';
import { applyCommand, type Command } from '../game/engine/commands';
import type { Game, Result } from '../game/engine/core';
import { stepGame } from '../game/engine/step';

export type Speed = 0.5 | 1 | 2 | 3;

export class LocalHost {
  game: Game;
  speed: Speed = 1;
  paused = false;
  /** incrementa ~10 vezes por segundo para a interface se atualizar */
  version = 0;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private listeners = new Set<() => void>();
  private lastEmit = 0;
  private stopped = false;
  onStep: (() => void) | null = null;

  constructor(game: Game) {
    this.game = game;
  }

  start(): void {
    this.stopped = false;
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.stopped) return;
      const dt = Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      this.advance(dt);
      if (now - this.lastEmit > 100) {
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

  private advance(realDt: number): void {
    const s = this.game.state;
    if (this.paused || s.phase !== 'running') { this.acc = 0; return; }
    this.acc += realDt * this.speed;
    let steps = 0;
    while (this.acc >= RULES.tick.dt && steps < 60) {
      stepGame(this.game);
      this.acc -= RULES.tick.dt;
      steps++;
    }
    if (steps) this.onStep?.();
  }

  /** Tempo de jogo interpolado entre ticks, para animações suaves. */
  renderTime(): number {
    const s = this.game.state;
    if (this.paused || s.phase !== 'running') return s.timeS;
    return s.timeS + Math.min(this.acc, RULES.tick.dt);
  }

  dispatch(cmd: Command): Result {
    const p = this.game.state.human;
    if (p < 0) return { ok: false, reason: 'Sem jogador humano.' };
    const r = applyCommand(this.game, p, cmd);
    this.emit();
    return r;
  }

  setSpeed(s: Speed): void { this.speed = s; this.emit(); }
  setPaused(p: boolean): void { this.paused = p; this.emit(); }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  emit(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }
}
