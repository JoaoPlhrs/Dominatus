// PaintWar em rede. Como no modo clássico, o anfitrião roda o motor e os
// bots e é a autoridade; os clientes desenham e mandam comandos.
//
// A cada ~250 ms o anfitrião manda uma diferença:
//   - campos de topo (tempo, fase, proteção, vencedor...) quando mudam;
//   - facções: só os campos que mudaram (números arredondados);
//   - frentes, barcos, solvente e obras: a lista inteira quando muda;
//   - células: só as que trocaram de dono, como pares [célula, dono];
//   - eventos novos.
// O retrato completo leva o dono das células em sequências (dono, repetições).
import { LocalPaintHost } from '../app/painthost';
import type { OnlineInfo, Speed } from '../app/host';
import type { GameMap } from '../game/map/graph';
import {
  applyPaint, checkPaint, makePaintGame, rebuildRuntime, setOwner, startPaint, type PaintCommand, type PaintGame, type PaintResult,
} from '../game/paint/engine';
import { gridFor } from '../game/paint/grid';
import type { PaintState } from '../game/paint/types';
import { SILENCE_MS, SYNC_MS, type Seat } from './hosts';
import type { NetMessage, NetRoom } from './transport';

const PING_MS = 2_000;

const TOP_KEYS = ['tick', 'timeS', 'phase', 'rng', 'nextId', 'protectUntilS', 'winner', 'eventSeq', 'settings'] as const;
const LIST_KEYS = ['attacks', 'boats', 'bombs', 'buildings'] as const;
/** campos das facções que o cliente não recebe (recalcula ou não usa) */
const SKIP = new Set(['cells', 'botNextS']);

export interface PaintSnap extends Omit<PaintState, 'own'> {
  /** dono das células em sequências: [dono, repetições, dono, repetições...] */
  own: number[];
}

export interface PaintDiff {
  n: number;
  top: Record<string, unknown>;
  players: Array<[number, Record<string, unknown>]>;
  lists: Record<string, unknown[]>;
  /** [célula, dono, célula, dono...] */
  cells: number[];
  events: PaintState['events'];
}

const round = (_k: string, x: unknown) => (typeof x === 'number' && !Number.isInteger(x) ? Math.round(x * 100) / 100 : x);
const js = (v: unknown) => JSON.stringify(v, round);

export function encodeOwners(own: Int16Array): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < own.length) {
    const o = own[i];
    let j = i + 1;
    while (j < own.length && own[j] === o) j++;
    out.push(o, j - i);
    i = j;
  }
  return out;
}

export function decodeOwners(rle: number[], n: number): Int16Array {
  const own = new Int16Array(n).fill(-1);
  let i = 0;
  for (let k = 0; k + 1 < rle.length && i < n; k += 2) {
    own.fill(rle[k], i, Math.min(n, i + rle[k + 1]));
    i += rle[k + 1];
  }
  return own;
}

export function snapshotOf(state: PaintState): PaintSnap {
  const { own, ...rest } = state;
  return { ...(JSON.parse(js(rest)) as Omit<PaintState, 'own'>), own: encodeOwners(own) };
}

export function stateFromSnap(snap: PaintSnap, cells: number): PaintState {
  return { ...snap, own: decodeOwners(snap.own, cells), human: -1 };
}

export class PaintDiffEncoder {
  private top = new Map<string, string>();
  private players: Array<Map<string, string>> = [];
  private lists = new Map<string, string>();
  private own: Int16Array = new Int16Array(0);
  private eventSeq = 0;
  private n = 0;

  reset(state: PaintState): void {
    this.top.clear();
    for (const k of TOP_KEYS) this.top.set(k, js(state[k]));
    this.players = state.players.map((pl) => {
      const m = new Map<string, string>();
      for (const [f, v] of Object.entries(pl)) if (!SKIP.has(f)) m.set(f, js(v));
      return m;
    });
    this.lists.clear();
    for (const k of LIST_KEYS) this.lists.set(k, js(state[k]));
    this.own = state.own.slice();
    this.eventSeq = state.eventSeq;
  }

  diff(state: PaintState): PaintDiff {
    const d: PaintDiff = { n: ++this.n, top: {}, players: [], lists: {}, cells: [], events: [] };
    for (const k of TOP_KEYS) {
      const v = js(state[k]);
      if (this.top.get(k) !== v) { this.top.set(k, v); d.top[k] = JSON.parse(v); }
    }
    state.players.forEach((pl, i) => {
      const mem = (this.players[i] ??= new Map());
      let ch: Record<string, unknown> | null = null;
      for (const [f, v] of Object.entries(pl)) {
        if (SKIP.has(f)) continue;
        const sv = js(f === 'troops' || f === 'gold' ? Math.round(v as number) : v);
        if (mem.get(f) !== sv) { mem.set(f, sv); (ch ??= {})[f] = JSON.parse(sv); }
      }
      if (ch) d.players.push([i, ch]);
    });
    for (const k of LIST_KEYS) {
      const v = js(state[k]);
      if (this.lists.get(k) !== v) { this.lists.set(k, v); d.lists[k] = JSON.parse(v); }
    }
    const own = state.own, seen = this.own;
    for (let c = 0; c < own.length; c++) {
      if (own[c] !== seen[c]) { seen[c] = own[c]; d.cells.push(c, own[c]); }
    }
    if (state.eventSeq !== this.eventSeq) {
      d.events = state.events.filter((e) => e.id > this.eventSeq);
      this.eventSeq = state.eventSeq;
    }
    return d;
  }
}

/** Lado do cliente: aplica a diferença no próprio estado. */
export function applyPaintDiff(game: PaintGame, d: PaintDiff): void {
  const s = game.state;
  for (const [k, v] of Object.entries(d.top)) (s as unknown as Record<string, unknown>)[k] = v;
  for (const [i, fields] of d.players) {
    if (s.players[i]) Object.assign(s.players[i], fields);
  }
  for (let k = 0; k + 1 < d.cells.length; k += 2) setOwner(game, d.cells[k], d.cells[k + 1]);
  for (const [k, v] of Object.entries(d.lists)) (s as unknown as Record<string, unknown>)[k] = v;
  if (d.events.length) {
    const have = s.events.length ? s.events[s.events.length - 1].id : 0;
    for (const e of d.events) if (e.id > have) s.events.push(e);
    if (s.events.length > 60) s.events.splice(0, s.events.length - 60);
  }
}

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

export class PaintNetHost extends LocalPaintHost {
  private room: NetRoom;
  private enc = new PaintDiffEncoder();
  private seats: Seat[];
  private stopTicker: (() => void) | null = null;
  private lastTick = 0;
  private lastSync = 0;
  private lastEmitAt = 0;

  constructor(game: PaintGame, room: NetRoom, seats: Seat[], code: string, spawnMs: number) {
    super(game, 0);
    this.room = room;
    this.seats = seats;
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

  close(): void {
    this.stop();
    this.room.send({ t: 'closed', d: 'O anfitrião encerrou a partida.' });
  }

  private maybeStart(): void {
    const s = this.game.state;
    if (s.phase !== 'spawn') return;
    const humans = s.players.filter((p) => p.kind === 'human');
    if (Date.now() >= this.online!.spawnEndsAt || (humans.length && humans.every((p) => p.spawned))) startPaint(this.game, Math.random);
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(2, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const wall = Date.now();
    this.maybeStart();
    for (const seat of this.seats) {
      if (seat.index !== 0 && seat.peerId && wall - (seat.seenAt ?? wall) > SILENCE_MS) this.onLeave(seat.peerId);
    }
    this.advance(dt);
    if (now - this.lastSync >= SYNC_MS) {
      this.lastSync = now;
      this.room.send({ t: 'pdiff', d: this.enc.diff(this.game.state) });
    }
    if (now - this.lastEmitAt > 100) {
      this.lastEmitAt = now;
      this.emit();
    }
  }

  override setSpeed(_s: Speed): void { /* online: sempre 1× */ }
  override setPaused(_p: boolean): void { /* online: não pausa */ }

  override dispatch(cmd: PaintCommand): PaintResult {
    const r = applyPaint(this.game, this.me, cmd);
    if (r.ok && cmd.type === 'spawn') this.maybeStart();
    this.emit();
    return r;
  }

  private onMessage(m: NetMessage, from: string): void {
    const seat = this.seats.find((x) => x.peerId === from);
    if (!seat) return;
    seat.seenAt = Date.now();
    if (m.t === 'bye') { this.onLeave(from); return; }
    if (m.t === 'cmd') {
      const { n, cmd } = (m.d ?? {}) as { n: number; cmd: PaintCommand };
      let r: PaintResult;
      try { r = applyPaint(this.game, seat.index, cmd); } catch { r = { ok: false, reason: 'Comando inválido.' }; }
      if (r.ok && cmd?.type === 'spawn') this.maybeStart();
      this.room.send({ t: 'res', d: { n, ok: r.ok, reason: r.ok ? '' : r.reason } }, from);
      if (r.ok) this.emit();
    } else if (m.t === 'resync') {
      this.room.send({ t: 'psnap', d: this.snapshot() }, from);
    }
  }

  private onLeave(peerId: string): void {
    const seat = this.seats.find((x) => x.peerId === peerId);
    if (!seat) return;
    seat.peerId = '';
    const pl = this.game.state.players[seat.index];
    if (pl && pl.kind === 'human') {
      pl.kind = 'bot';
      pl.difficulty = this.game.state.settings.difficulty;
      pl.botNextS = this.game.state.timeS + 1;
    }
    this.emit();
  }

  rejoin(peerId: string, token: string): Seat | null {
    const seat = this.seats.find((x) => x.token === token);
    if (!seat) return null;
    seat.peerId = peerId;
    seat.seenAt = Date.now();
    const pl = this.game.state.players[seat.index];
    if (pl && pl.kind === 'bot') { pl.kind = 'human'; pl.difficulty = null; }
    return seat;
  }

  snapshot(): PaintSnap {
    return snapshotOf(this.game.state);
  }
}

export class PaintNetClient extends LocalPaintHost {
  private room: NetRoom;
  private hostId: string;
  private lastDiffAt = performance.now();
  private n = 0;
  private lastN = 0;
  private closed = false;
  private beat: ReturnType<typeof setInterval> | null = null;
  private bye = () => this.room.send({ t: 'bye' }, this.hostId);

  constructor(map: GameMap, snap: PaintSnap, room: NetRoom, hostId: string, me: number, code: string, spawnMs: number) {
    super(makePaintGame(map, stateFromSnap(snap, gridFor(map).kind.length)), me);
    this.room = room;
    this.hostId = hostId;
    this.online = { role: 'client', code, spawnEndsAt: Date.now() + spawnMs, lost: '' };
    room.onMessage((m, from) => this.onMessage(m, from));
    room.onLeave((id) => {
      if (id === this.hostId) this.lose('A conexão com o anfitrião caiu. A partida terminou para você.');
    });
  }

  override start(): void {
    this.beat = setInterval(() => {
      if (this.closed) return;
      this.room.send({ t: 'ping' }, this.hostId);
      if (performance.now() - this.lastDiffAt > SILENCE_MS) this.lose('O anfitrião parou de responder. A partida terminou para você.');
    }, PING_MS);
    try { window.addEventListener('pagehide', this.bye); } catch { /* fora do navegador */ }
  }

  override stop(): void {
    if (!this.closed && !this.online?.lost) this.bye();
    this.closed = true;
    if (this.beat) clearInterval(this.beat);
    try { window.removeEventListener('pagehide', this.bye); } catch { /* fora do navegador */ }
  }

  private lose(text: string): void {
    if (!this.online || this.online.lost) return;
    this.online = { ...this.online, lost: text } as OnlineInfo;
    this.emit();
  }

  private onMessage(m: NetMessage, from: string): void {
    if (this.closed || from !== this.hostId) return;
    if (m.t === 'pdiff') {
      const d = m.d as PaintDiff;
      if (this.lastN && d.n !== this.lastN + 1) this.room.send({ t: 'resync' }, this.hostId);
      this.lastN = d.n;
      applyPaintDiff(this.game, d);
      this.lastDiffAt = performance.now();
      this.emit();
    } else if (m.t === 'psnap') {
      const snap = m.d as PaintSnap;
      const next = stateFromSnap(snap, this.game.grid.kind.length);
      this.game.state = next;
      rebuildRuntime(this.game);
      this.onReplace?.();
      this.emit();
    } else if (m.t === 'res') {
      const r = m.d as { ok: boolean; reason: string };
      if (!r.ok && r.reason) this.onNotice?.(r.reason);
    } else if (m.t === 'closed') {
      this.lose(String(m.d || 'O anfitrião encerrou a partida.'));
    }
  }

  override renderTime(): number {
    const s = this.game.state;
    if (s.phase !== 'running') return s.timeS;
    return s.timeS + Math.min(0.35, (performance.now() - this.lastDiffAt) / 1000);
  }

  /** Valida localmente (resposta imediata) e manda ao anfitrião. */
  override dispatch(cmd: PaintCommand): PaintResult {
    if (this.online?.lost) return { ok: false, reason: 'Sem conexão com o anfitrião.' };
    const r = checkPaint(this.game, this.me, cmd);
    if (!r.ok) return r;
    this.room.send({ t: 'cmd', d: { n: ++this.n, cmd } }, this.hostId);
    return r;
  }

  override setSpeed(): void {}
  override setPaused(): void {}
}
