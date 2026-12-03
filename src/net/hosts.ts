// Partida em rede. O anfitrião roda o motor (com os bots) e é a autoridade:
// valida os comandos dos clientes com as mesmas regras do jogo solo e manda
// o estado em diferenças compactas. Os clientes só desenham e enviam
// intenções — o mesmo caminho de comandos do jogo local.
import { LocalHost, type GameHost, type OnlineInfo, type Speed } from '../app/host';
import { applyCommand, type Command } from '../game/engine/commands';
import type { Game, Result } from '../game/engine/core';
import { forceStart, takeOverByBot } from '../game/engine/create';
import type { GameState } from '../game/state/types';
import { computeEcon } from '../game/systems/economy';
import { DiffEncoder, adoptSnapshot, applyDiff, type StateDiff } from './sync';
import type { NetMessage, NetRoom } from './transport';

export const SYNC_MS = 250;
/** sem notícias de um lado por este tempo: considera que saiu */
export const SILENCE_MS = 12_000;
const PING_MS = 2_000;

/** Relógio que continua batendo com a aba em segundo plano (Worker). */
function makeTicker(ms: number, fn: () => void): () => void {
  try {
    const src = `let t=setInterval(()=>postMessage(0),${ms});onmessage=()=>{clearInterval(t);close()}`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = fn;
    return () => { w.postMessage(0); w.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }
}

export interface Seat {
  peerId: string;
  token: string;
  index: number;
  /** última mensagem recebida (Date.now) */
  seenAt?: number;
}

export class NetHost extends LocalHost {
  private room: NetRoom;
  private enc = new DiffEncoder();
  private seats: Seat[];
  private stopTicker: (() => void) | null = null;
  private lastTick = 0;
  private lastSync = 0;
  private lastEmitAt = 0;

  constructor(game: Game, room: NetRoom, seats: Seat[], code: string, spawnMs: number) {
    super(game);
    this.room = room;
    this.seats = seats;
    this.maxSteps = 40;
    this.online = { role: 'host', code, spawnEndsAt: Date.now() + spawnMs, lost: '' };
    for (const seat of seats) seat.seenAt = Date.now();
    this.enc.reset(game.state);
    room.onMessage((m, from) => this.onMessage(m, from));
    room.onLeave((id) => this.onLeave(id));
  }

  override start(): void {
    this.lastTick = performance.now();
    this.stopTicker = makeTicker(50, () => this.tick());
  }

  override stop(): void {
    this.stopTicker?.();
    this.stopTicker = null;
  }

  /** O anfitrião encerra: avisa os clientes. */
  close(): void {
    this.stop();
    this.room.send({ t: 'closed', d: 'O anfitrião encerrou a partida.' });
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(2, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const s = this.game.state;
    const wall = Date.now();
    if (s.phase === 'spawn' && wall >= this.online!.spawnEndsAt) forceStart(this.game);
    for (const seat of this.seats) {
      if (seat.index !== 0 && seat.peerId && wall - (seat.seenAt ?? wall) > SILENCE_MS) this.onLeave(seat.peerId);
    }
    this.advance(dt);
    if (now - this.lastSync >= SYNC_MS) {
      this.lastSync = now;
      this.room.send({ t: 'diff', d: this.enc.diff(s) });
    }
    if (now - this.lastEmitAt > 100) {
      this.lastEmitAt = now;
      this.emit();
    }
  }

  override setSpeed(_s: Speed): void { /* online: sempre 1× */ }
  override setPaused(_p: boolean): void { /* online: não pausa */ }

  seatOf(peerId: string): Seat | undefined {
    return this.seats.find((x) => x.peerId === peerId);
  }

  private onMessage(m: NetMessage, from: string): void {
    const seat = this.seatOf(from);
    if (!seat) return;
    seat.seenAt = Date.now();
    if (m.t === 'bye') { this.onLeave(from); return; }
    if (m.t === 'cmd') {
      const { n, cmd } = (m.d ?? {}) as { n: number; cmd: Command };
      const r = applyCommand(this.game, seat.index, cmd);
      this.room.send({ t: 'res', d: { n, ok: r.ok, reason: r.ok ? '' : r.reason } }, from);
      if (r.ok) this.emit();
    } else if (m.t === 'resync') {
      this.room.send({ t: 'snap', d: this.enc.snapshot(this.game.state) }, from);
    }
  }

  private onLeave(peerId: string): void {
    const seat = this.seatOf(peerId);
    if (!seat) return;
    seat.peerId = '';
    takeOverByBot(this.game, seat.index);
    this.emit();
  }

  /** Alguém voltou com o mesmo token: devolve o assento (se um bot o assumiu). */
  rejoin(peerId: string, token: string): Seat | null {
    const seat = this.seats.find((x) => x.token === token);
    if (!seat) return null;
    seat.peerId = peerId;
    seat.seenAt = Date.now();
    const pl = this.game.state.players[seat.index];
    if (pl.isBot) {
      pl.isBot = false;
      pl.profile = null;
      pl.difficulty = null;
    }
    return seat;
  }

  snapshot(): GameState {
    return this.enc.snapshot(this.game.state);
  }
}

export class NetClient implements GameHost {
  game: Game;
  speed: Speed = 1;
  paused = false;
  version = 0;
  online: OnlineInfo;
  onNotice: ((text: string) => void) | null = null;
  private room: NetRoom;
  private hostId: string;
  private me: number;
  private listeners = new Set<() => void>();
  private lastDiffAt = performance.now();
  private n = 0;
  private lastN = 0;
  private closed = false;
  private beat: ReturnType<typeof setInterval> | null = null;
  private bye = () => this.room.send({ t: 'bye' }, this.hostId);

  constructor(game: Game, room: NetRoom, hostId: string, me: number, code: string, spawnMs: number) {
    this.game = game;
    this.room = room;
    this.hostId = hostId;
    this.me = me;
    adoptSnapshot(game.state, me);
    this.online = { role: 'client', code, spawnEndsAt: Date.now() + spawnMs, lost: '' };
    room.onMessage((m, from) => this.onMessage(m, from));
    room.onLeave((id) => {
      if (id === this.hostId) this.lose('A conexão com o anfitrião caiu. A partida terminou para você.');
    });
  }

  /** O relógio é o do anfitrião; aqui só os batimentos de presença. */
  start(): void {
    this.beat = setInterval(() => {
      if (this.closed) return;
      this.room.send({ t: 'ping' }, this.hostId);
      if (performance.now() - this.lastDiffAt > SILENCE_MS) this.lose('O anfitrião parou de responder. A partida terminou para você.');
    }, PING_MS);
    try { window.addEventListener('pagehide', this.bye); } catch { /* fora do navegador */ }
  }

  stop(): void {
    if (!this.closed && !this.online.lost) this.bye();
    this.closed = true;
    if (this.beat) clearInterval(this.beat);
    try { window.removeEventListener('pagehide', this.bye); } catch { /* fora do navegador */ }
  }

  private lose(text: string): void {
    if (this.online.lost) return;
    this.online = { ...this.online, lost: text };
    this.emit();
  }

  private onMessage(m: NetMessage, from: string): void {
    if (this.closed || from !== this.hostId) return;
    const s = this.game.state;
    if (m.t === 'diff') {
      const d = m.d as StateDiff;
      if (this.lastN && d.n !== this.lastN + 1) this.room.send({ t: 'resync' }, this.hostId);
      this.lastN = d.n;
      applyDiff(s, d, this.me);
      computeEcon(this.game);
      this.lastDiffAt = performance.now();
      this.emit();
    } else if (m.t === 'snap') {
      const snap = adoptSnapshot(m.d as GameState, this.me);
      Object.assign(s, snap);
      computeEcon(this.game);
      this.emit();
    } else if (m.t === 'res') {
      const r = m.d as { ok: boolean; reason: string };
      if (!r.ok && r.reason) this.onNotice?.(r.reason);
    } else if (m.t === 'closed') {
      this.lose(String(m.d || 'O anfitrião encerrou a partida.'));
    }
  }

  renderTime(): number {
    const s = this.game.state;
    if (s.phase !== 'running') return s.timeS;
    return s.timeS + Math.min(0.35, (performance.now() - this.lastDiffAt) / 1000);
  }

  /** Valida numa cópia (resposta imediata) e envia ao anfitrião. */
  dispatch(cmd: Command): Result {
    if (this.online.lost) return { ok: false, reason: 'Sem conexão com o anfitrião.' };
    const trial: Game = { map: this.game.map, state: structuredClone(this.game.state) };
    const r = applyCommand(trial, this.me, cmd);
    if (!r.ok) return r;
    this.room.send({ t: 'cmd', d: { n: ++this.n, cmd } }, this.hostId);
    return r;
  }

  setSpeed(): void {}
  setPaused(): void {}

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
