// Executa o motor localmente com passo fixo, velocidade e pausa. A interface
// só envia comandos por aqui; um servidor autoritativo poderia ocupar o mesmo
// lugar no multijogador (mesmos comandos, mesmo estado serializável).
import { PERF } from './perf';
import { RULES } from '../game/config/rules';
import { applyCommand, type Command } from '../game/engine/commands';
import type { Game, Result } from '../game/engine/core';
import { stepGame } from '../game/engine/step';

export type Speed = 0.5 | 1 | 2 | 3;

/** Informação da partida online mostrada na interface. */
export interface OnlineInfo {
  role: 'host' | 'client';
  code: string;
  /** instante (Date.now) em que termina a escolha dos territórios iniciais */
  spawnEndsAt: number;
  /** conexão com o anfitrião perdida ou anfitrião saiu */
  lost: string;
}

/** O que a tela da partida precisa de quem roda o jogo (local ou em rede). */
export interface GameHost {
  game: Game;
  speed: Speed;
  paused: boolean;
  version: number;
  online: OnlineInfo | null;
  /** avisos que chegam fora do fluxo dos comandos (ex.: recusa do anfitrião) */
  onNotice: ((text: string) => void) | null;
  start(): void;
  stop(): void;
  renderTime(): number;
  dispatch(cmd: Command): Result;
  setSpeed(s: Speed): void;
  setPaused(p: boolean): void;
  subscribe: (fn: () => void) => () => void;
  getVersion: () => number;
  emit(): void;
}

export class LocalHost implements GameHost {
  game: Game;
  speed: Speed = 1;
  paused = false;
  /** incrementa ~10 vezes por segundo para a interface se atualizar */
  version = 0;
  protected acc = 0;
  private last = 0;
  private raf = 0;
  protected listeners = new Set<() => void>();
  private lastEmit = 0;
  private stopped = false;
  onStep: (() => void) | null = null;
  protected maxSteps = 60;
  online: OnlineInfo | null = null;
  onNotice: ((text: string) => void) | null = null;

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
    while (this.acc >= RULES.tick.dt && steps < this.maxSteps) {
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
    return () => { this.listeners.delete(fn); };
  };

  getVersion = (): number => this.version;

  emit(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }
}
