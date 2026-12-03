// Sessão online: sala (código de 6 dígitos), busca de partida pública,
// escolha das cartas do modo Ascensão e início da partida.
//
// Quem cria a sala é o anfitrião. Na busca pública, cada interessado entra
// numa sala de anúncios do modo escolhido, espera alguns segundos pelos
// anúncios de salas abertas e entra na melhor; se não houver nenhuma, abre
// a própria e passa a anunciá-la. Quando dois anfitriões solitários se
// enxergam, o de código maior migra para a sala do outro.
import { createStore } from '../app/store';
import { loadMap } from '../app/maps';
import type { GameHost } from '../app/host';
import type { Difficulty } from '../game/config/bots';
import { FACTION_STYLES } from '../game/config/factions';
import { POWER_IDS, dealCards, type PowerId } from '../game/config/powers';
import { presetForMap } from '../game/config/rules';
import { createGame } from '../game/engine/create';
import type { GameMap } from '../game/map/graph';
import type { GameMode, GameState, MatchSettings } from '../game/state/types';
import { NetClient, NetHost, type Seat } from './hosts';
import type { PaintHost } from '../app/painthost';
import { createPaint } from '../game/paint/engine';
import { paintSettingsFrom } from '../game/paint/setup';
import { PaintNetClient, PaintNetHost, type PaintSnap } from './paintnet';
import { openRoom, type NetMessage, type NetRoom } from './transport';

export const PROTOCOL = 1;
export const MAX_HUMANS = 8;
export const SPAWN_MS = 30_000;
export const DRAFT_MS = 25_000;
export const PUBLIC_COUNTDOWN_MS = 45_000;
const SEARCH_MS = 6_000;
const JOIN_TIMEOUT_MS = 20_000;
const AD_EVERY_MS = 2_500;

export type Stage = 'idle' | 'searching' | 'connecting' | 'lobby' | 'draft' | 'launching' | 'game' | 'error';

export interface Member {
  id: string;
  name: string;
  style: number;
  token: string;
  picked: boolean;
}

export interface LobbyConfig {
  mode: GameMode;
  mapId: string;
  bots: number;
  difficulty: Difficulty;
  timeLimitMin: number;
  dominationShare: number;
  isPublic: boolean;
}

export interface Profile {
  name: string;
  style: number;
}

export interface SessionView {
  stage: Stage;
  role: 'host' | 'client' | null;
  code: string;
  selfId: string;
  hostId: string;
  members: Member[];
  config: LobbyConfig;
  hand: PowerId[];
  pick: PowerId | null;
  draftEndsAt: number;
  countdownEndsAt: number;
  error: string;
  status: string;
}

interface LobbyMsg {
  v: number;
  hostId: string;
  code: string;
  config: LobbyConfig;
  members: Member[];
  stage: 'lobby' | 'draft' | 'game';
  countdownIn: number;
}

interface AdMsg {
  code: string;
  hostId: string;
  members: number;
  mapId: string;
  stage: 'lobby' | 'draft' | 'game';
}

interface StartMsg {
  mapId: string;
  seats: Record<string, number>;
  snap: GameState | PaintSnap;
  spawnIn: number;
  /** modo da partida (PaintWar usa outro estado) */
  mode?: GameMode;
}

function newToken(): string {
  try {
    const k = 'dominatus.token';
    let t = sessionStorage.getItem(k);
    if (!t) { t = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem(k, t); }
    return t;
  } catch {
    return Math.random().toString(36).slice(2);
  }
}

export function randomCode(): string {
  return String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
}

export function validCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

const roomOf = (code: string) => `sala-${code}`;
const lobbyOf = (mode: GameMode) => `anuncios-${mode}`;

export function defaultConfig(mode: GameMode, isPublic: boolean): LobbyConfig {
  return { mode, mapId: 'europe', bots: 5, difficulty: 'normal', timeLimitMin: 20, dominationShare: 0.55, isPublic };
}

export class OnlineSession {
  readonly view = createStore<SessionView>({
    stage: 'idle', role: null, code: '', selfId: '', hostId: '', members: [], config: defaultConfig('classico', false),
    hand: [], pick: null, draftEndsAt: 0, countdownEndsAt: 0, error: '', status: '',
  });
  /** chamado quando a partida começa */
  onLaunch: ((host: GameHost | PaintHost) => void) | null = null;

  private room: NetRoom | null = null;
  private lobby: NetRoom | null = null;
  private profile: Profile = { name: 'Jogador', style: 0 };
  private token = newToken();
  private timers: Array<ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>> = [];
  private hands: Record<string, PowerId[]> = {};
  private picks: Record<string, PowerId> = {};
  private netHost: NetHost | PaintNetHost | null = null;
  private client: NetClient | PaintNetClient | null = null;
  private ended = false;
  private gen = 0;

  get v(): SessionView {
    return this.view.get();
  }

  private set(p: Partial<SessionView>): void {
    if (!this.ended) this.view.set(p);
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms));
  }

  private every(ms: number, fn: () => void): void {
    this.timers.push(setInterval(fn, ms));
  }

  private clearTimers(): void {
    for (const t of this.timers) { clearTimeout(t as ReturnType<typeof setTimeout>); clearInterval(t as ReturnType<typeof setInterval>); }
    this.timers = [];
  }

  private fail(text: string): void {
    this.closeRooms();
    this.set({ stage: 'error', error: text, status: '' });
  }

  private closeRooms(): void {
    this.clearTimers();
    this.gen++;
    this.room?.leave();
    this.lobby?.leave();
    this.room = null;
    this.lobby = null;
  }

  /** Sai de tudo (menu). */
  leave(): void {
    if (this.v.role === 'client' && this.v.hostId && !this.client) this.room?.send({ t: 'bye' }, this.v.hostId);
    if (this.netHost) this.netHost.close();
    this.netHost?.stop();
    this.client?.stop();
    this.netHost = null;
    this.client = null;
    // dá tempo de a mensagem de encerramento sair antes de fechar a conexão
    const room = this.room;
    this.room = null;
    this.closeRooms();
    if (room) setTimeout(() => room.leave(), 300);
    this.ended = true;
  }

  // ------------------------------------------------------------ anfitrião

  async createRoom(profile: Profile, config: LobbyConfig, code = randomCode()): Promise<void> {
    this.profile = profile;
    this.set({ stage: 'connecting', status: 'Abrindo a sala…', error: '', role: 'host', code, config });
    let room: NetRoom;
    try {
      room = await openRoom(roomOf(code));
    } catch (e) {
      this.fail(`Não foi possível abrir a conexão: ${(e as Error).message}`);
      return;
    }
    if (this.ended) { room.leave(); return; }
    this.room = room;
    const me: Member = { id: room.selfId, name: profile.name, style: profile.style, token: this.token, picked: false };
    this.set({ stage: 'lobby', status: '', selfId: room.selfId, hostId: room.selfId, members: [me] });
    room.onMessage((m, from) => this.hostMessage(m, from));
    room.onLeave((id) => this.hostPeerLeft(id));
    if (config.isPublic) await this.advertise();
    void loadMap(config.mapId).catch(() => {});
  }

  private lobbyMsg(): LobbyMsg {
    const v = this.v;
    const stage = v.stage === 'draft' ? 'draft' : v.stage === 'lobby' ? 'lobby' : 'game';
    return { v: PROTOCOL, hostId: v.selfId, code: v.code, config: v.config, members: v.members, stage, countdownIn: v.countdownEndsAt ? Math.max(0, v.countdownEndsAt - Date.now()) : 0 };
  }

  private broadcastLobby(): void {
    this.room?.send({ t: 'lobby', d: this.lobbyMsg() });
    this.sendAd();
  }

  private hostMessage(m: NetMessage, from: string): void {
    const v = this.v;
    if (m.t === 'hello') {
      const h = m.d as { name: string; style: number; token: string; v: number };
      if (!h || h.v !== PROTOCOL) { this.room?.send({ t: 'full', d: 'Versão do jogo diferente: recarregue a página.' }, from); return; }
      if (v.stage === 'game' || v.stage === 'launching') {
        const seat = this.netHost?.rejoin(from, String(h.token));
        if (seat && this.netHost) {
          // quem volta ainda não sabe quem é o anfitrião: a sala vem antes
          this.room?.send({ t: 'lobby', d: this.lobbyMsg() }, from);
          this.room?.send({ t: 'start', d: { mapId: v.config.mapId, mode: v.config.mode, seats: { [from]: seat.index }, snap: this.netHost.snapshot(), spawnIn: Math.max(0, this.netHost.online!.spawnEndsAt - Date.now()) } satisfies StartMsg }, from);
        } else {
          this.room?.send({ t: 'full', d: 'A partida desta sala já começou.' }, from);
        }
        return;
      }
      if (v.stage === 'draft') { this.room?.send({ t: 'full', d: 'A partida desta sala já está começando.' }, from); return; }
      if (v.stage !== 'lobby') return;
      const members = v.members.filter((x) => x.id !== from && x.token !== h.token);
      if (members.length >= MAX_HUMANS) { this.room?.send({ t: 'full', d: `A sala está cheia (${MAX_HUMANS} jogadores).` }, from); return; }
      const style = Number.isInteger(h.style) && h.style >= 0 && h.style < FACTION_STYLES.length ? h.style : 0;
      members.push({ id: from, name: String(h.name || 'Jogador').slice(0, 28), style, token: String(h.token).slice(0, 64), picked: false });
      this.set({ members });
      this.updateCountdown();
      this.broadcastLobby();
    } else if (m.t === 'bye') {
      this.hostPeerLeft(from);
    } else if (m.t === 'pick' && v.stage === 'draft') {
      const id = m.d as PowerId;
      if (this.hands[from]?.includes(id)) this.setPick(from, id);
    }
  }

  private hostPeerLeft(id: string): void {
    const v = this.v;
    if (v.stage !== 'lobby' && v.stage !== 'draft') return;
    if (!v.members.some((x) => x.id === id)) return;
    this.set({ members: v.members.filter((x) => x.id !== id) });
    delete this.hands[id];
    delete this.picks[id];
    this.updateCountdown();
    this.broadcastLobby();
    if (v.stage === 'draft') this.checkDraftDone();
  }

  /** Salas públicas começam sozinhas pouco depois do segundo jogador. */
  private updateCountdown(): void {
    const v = this.v;
    if (!v.config.isPublic || v.stage !== 'lobby') return;
    if (v.members.length >= 2 && !v.countdownEndsAt) {
      const gen = this.gen;
      this.set({ countdownEndsAt: Date.now() + PUBLIC_COUNTDOWN_MS });
      this.later(PUBLIC_COUNTDOWN_MS, () => { if (gen === this.gen && this.v.stage === 'lobby' && this.v.countdownEndsAt) this.startMatch(); });
    } else if (v.members.length < 2 && v.countdownEndsAt) {
      this.set({ countdownEndsAt: 0 });
    }
  }

  updateConfig(patch: Partial<LobbyConfig>): void {
    if (this.v.role !== 'host' || this.v.stage !== 'lobby') return;
    const config = { ...this.v.config, ...patch, isPublic: this.v.config.isPublic };
    if (patch.mapId) void loadMap(patch.mapId).catch(() => {});
    this.set({ config });
    this.broadcastLobby();
  }

  startMatch(): void {
    const v = this.v;
    if (v.role !== 'host' || v.stage !== 'lobby') return;
    if (v.config.mode === 'ascensao') this.beginDraft();
    else void this.launch();
  }

  private beginDraft(): void {
    const v = this.v;
    const dealt = dealCards(Math.floor(Math.random() * 2 ** 31), v.members.length);
    this.hands = {};
    this.picks = {};
    v.members.forEach((m, i) => { this.hands[m.id] = dealt[i]; });
    const endsAt = Date.now() + DRAFT_MS;
    this.set({ stage: 'draft', hand: this.hands[v.selfId], pick: null, draftEndsAt: endsAt, countdownEndsAt: 0, members: v.members.map((m) => ({ ...m, picked: false })) });
    this.room?.send({ t: 'draft', d: { hands: this.hands, endsIn: DRAFT_MS } });
    this.broadcastLobby();
    const gen = this.gen;
    this.later(DRAFT_MS + 500, () => { if (gen === this.gen && this.v.stage === 'draft') void this.launch(); });
  }

  private setPick(id: string, power: PowerId): void {
    this.picks[id] = power;
    this.set({ members: this.v.members.map((m) => (m.id === id ? { ...m, picked: true } : m)) });
    this.broadcastLobby();
    this.checkDraftDone();
  }

  private checkDraftDone(): void {
    const v = this.v;
    if (v.stage === 'draft' && v.members.every((m) => this.picks[m.id])) void this.launch();
  }

  private async launch(): Promise<void> {
    const v = this.v;
    if (v.role !== 'host' || (v.stage !== 'lobby' && v.stage !== 'draft')) return;
    this.set({ stage: 'launching', status: 'Preparando o mapa…', countdownEndsAt: 0 });
    this.room?.send({ t: 'lobby', d: { ...this.lobbyMsg(), stage: 'game' } });
    this.lobby?.leave();
    this.lobby = null;
    let map: GameMap;
    try {
      map = await loadMap(v.config.mapId);
    } catch (e) {
      this.fail((e as Error).message);
      return;
    }
    const members = this.v.members;
    const c = v.config;
    const settings: MatchSettings = {
      mapId: c.mapId,
      seed: Math.floor(Math.random() * 2 ** 31),
      bots: Math.max(0, Math.min(FACTION_STYLES.length - members.length, c.bots)),
      difficulty: c.difficulty,
      dominationShare: c.dominationShare,
      timeLimitMin: c.timeLimitMin,
      allianceVictory: false,
      humanName: '',
      humanStyle: 0,
      mode: c.mode,
      seats: members.map((m) => ({
        name: m.name,
        style: m.style,
        power: c.mode === 'ascensao' ? (this.picks[m.id] ?? this.hands[m.id]?.[0] ?? POWER_IDS[0]) : null,
      })),
    };
    const seats: Seat[] = members.map((m, i) => ({ peerId: m.id, token: m.token, index: i }));
    const host = c.mode === 'paintwar'
      ? new PaintNetHost(createPaint(map, paintSettingsFrom(settings)), this.room!, seats, v.code, SPAWN_MS)
      : new NetHost(createGame(map, settings), this.room!, seats, v.code, SPAWN_MS);
    this.netHost = host;
    const seatMap: Record<string, number> = {};
    for (const s of seats) seatMap[s.peerId] = s.index;
    this.room!.send({ t: 'start', d: { mapId: c.mapId, mode: c.mode, seats: seatMap, snap: host.snapshot(), spawnIn: SPAWN_MS } satisfies StartMsg });
    host.start();
    this.set({ stage: 'game', status: '' });
    this.onLaunch?.(host);
  }

  // ------------------------------------------------------------ cliente

  async joinCode(profile: Profile, code: string): Promise<void> {
    if (!validCode(code)) { this.set({ stage: 'error', error: 'O código tem 6 dígitos.' }); return; }
    this.profile = profile;
    this.set({ stage: 'connecting', status: `Procurando a sala ${code}…`, error: '', role: 'client', code });
    let room: NetRoom;
    try {
      room = await openRoom(roomOf(code));
    } catch (e) {
      this.fail(`Não foi possível abrir a conexão: ${(e as Error).message}`);
      return;
    }
    if (this.ended) { room.leave(); return; }
    this.room = room;
    this.set({ selfId: room.selfId });
    const hello = (to?: string) => room.send({ t: 'hello', d: { name: profile.name, style: profile.style, token: this.token, v: PROTOCOL } }, to);
    room.onJoin((id) => hello(id));
    for (const id of room.peers()) hello(id);
    room.onMessage((m, from) => this.clientMessage(m, from));
    room.onLeave((id) => {
      if (id === this.v.hostId && this.v.stage !== 'game') this.fail('O anfitrião fechou a sala.');
    });
    const gen = this.gen;
    this.later(JOIN_TIMEOUT_MS, () => {
      if (gen === this.gen && this.v.stage === 'connecting') this.fail(`Nenhuma sala com o código ${code} respondeu. Confira o código e se o anfitrião ainda está na sala.`);
    });
  }

  private clientMessage(m: NetMessage, from: string): void {
    const v = this.v;
    if (m.t === 'lobby') {
      const d = m.d as LobbyMsg;
      if (!d || d.hostId !== from || (v.hostId && v.hostId !== from)) return;
      if (d.v !== PROTOCOL) { this.fail('A sala usa outra versão do jogo: recarregue a página.'); return; }
      void loadMap(d.config.mapId).catch(() => {});
      const stage: Stage = v.stage === 'game' || v.stage === 'launching' ? v.stage : d.stage === 'draft' ? 'draft' : d.stage === 'game' ? 'launching' : 'lobby';
      this.set({
        hostId: from, code: d.code, config: d.config, members: d.members, stage, status: stage === 'launching' ? 'Preparando o mapa…' : '',
        countdownEndsAt: d.countdownIn ? Date.now() + d.countdownIn : 0,
      });
      return;
    }
    // recusa de entrada chega antes de se saber quem é o anfitrião
    if (m.t === 'full' && v.stage === 'connecting') { this.fail(String(m.d)); return; }
    if (from !== v.hostId) return;
    if (m.t === 'full') this.fail(String(m.d));
    else if (m.t === 'draft') {
      const d = m.d as { hands: Record<string, PowerId[]>; endsIn: number };
      this.set({ stage: 'draft', hand: d.hands[v.selfId] ?? [], pick: null, draftEndsAt: Date.now() + d.endsIn });
    } else if (m.t === 'start') void this.clientStart(m.d as StartMsg);
    else if (m.t === 'closed' && v.stage !== 'game') this.fail(String(m.d || 'O anfitrião fechou a sala.'));
  }

  private async clientStart(d: StartMsg): Promise<void> {
    const me = d.seats[this.v.selfId];
    if (me === undefined || this.client) return;
    this.set({ stage: 'launching', status: 'Preparando o mapa…' });
    let map: GameMap;
    try {
      map = await loadMap(d.mapId);
    } catch (e) {
      this.fail((e as Error).message);
      return;
    }
    const client = d.mode === 'paintwar'
      ? new PaintNetClient(map, d.snap as PaintSnap, this.room!, this.v.hostId, me, this.v.code, d.spawnIn)
      : new NetClient({ map, state: d.snap as GameState }, this.room!, this.v.hostId, me, this.v.code, d.spawnIn);
    this.client = client;
    client.start();
    // o mapa pode ter demorado: pede um estado novo
    this.room!.send({ t: 'resync' }, this.v.hostId);
    this.set({ stage: 'game', status: '' });
    this.onLaunch?.(client);
  }

  pickCard(power: PowerId): void {
    const v = this.v;
    if (v.stage !== 'draft' || !v.hand.includes(power)) return;
    this.set({ pick: power });
    if (v.role === 'host') this.setPick(v.selfId, power);
    else this.room?.send({ t: 'pick', d: power }, v.hostId);
  }

  // ------------------------------------------------------------ partida pública

  async quickMatch(profile: Profile, mode: GameMode): Promise<void> {
    this.profile = profile;
    this.set({ stage: 'searching', status: 'Procurando partidas abertas…', error: '', config: defaultConfig(mode, true) });
    let lobby: NetRoom;
    try {
      lobby = await openRoom(lobbyOf(mode));
    } catch (e) {
      this.fail(`Não foi possível abrir a conexão: ${(e as Error).message}`);
      return;
    }
    if (this.ended) { lobby.leave(); return; }
    this.lobby = lobby;
    const ads = new Map<string, AdMsg & { at: number }>();
    lobby.onMessage((m, from) => {
      if (m.t !== 'ad') return;
      const ad = m.d as AdMsg;
      if (!ad || ad.hostId !== from || !validCode(ad.code)) return;
      ads.set(from, { ...ad, at: Date.now() });
      this.maybeMigrate(ad);
    });
    const gen = this.gen;
    this.later(SEARCH_MS, () => {
      if (gen !== this.gen || this.v.stage !== 'searching') return;
      const open = [...ads.values()].filter((a) => a.stage === 'lobby' && a.members < MAX_HUMANS && Date.now() - a.at < 10_000);
      open.sort((a, b) => b.members - a.members || a.code.localeCompare(b.code));
      if (open.length) {
        this.lobby?.leave();
        this.lobby = null;
        void this.joinCode(profile, open[0].code);
      } else {
        const preset = presetForMap(150);
        void this.createRoom(profile, { ...defaultConfig(mode, true), bots: preset.bots - 2 });
      }
    });
  }

  private async advertise(): Promise<void> {
    if (!this.lobby) {
      try {
        this.lobby = await openRoom(lobbyOf(this.v.config.mode));
      } catch {
        return;
      }
      this.lobby.onMessage((m, from) => {
        if (m.t !== 'ad') return;
        const ad = m.d as AdMsg;
        if (ad && ad.hostId === from) this.maybeMigrate(ad);
      });
    }
    this.lobby.onJoin((id) => this.sendAd(id));
    this.sendAd();
    this.every(AD_EVERY_MS, () => this.sendAd());
  }

  private sendAd(to?: string): void {
    const v = this.v;
    if (!this.lobby || v.role !== 'host' || !v.config.isPublic) return;
    const ad: AdMsg = { code: v.code, hostId: this.lobby.selfId, members: v.members.length, mapId: v.config.mapId, stage: v.stage === 'lobby' ? 'lobby' : 'game' };
    this.lobby.send({ t: 'ad', d: ad }, to);
  }

  /** Dois anfitriões públicos sozinhos: o de código maior entra na sala do outro. */
  private maybeMigrate(ad: AdMsg): void {
    const v = this.v;
    if (v.role !== 'host' || !v.config.isPublic || v.stage !== 'lobby' || v.members.length !== 1) return;
    if (ad.stage !== 'lobby' || ad.members >= MAX_HUMANS || ad.code >= v.code) return;
    const profile = this.profile;
    this.closeRooms();
    void this.joinCode(profile, ad.code);
  }
}
