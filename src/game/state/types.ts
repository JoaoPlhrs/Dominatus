// Estado serializável de uma partida. Tudo aqui é dado puro (sem classes),
// para poder ser copiado, salvo, enviado por rede e reproduzido.
import type { BotProfileId, Difficulty } from '../config/bots';
import type { BuildingType } from '../config/buildings';
import type { PowerId } from '../config/powers';

export type GameMode = 'classico' | 'ascensao' | 'paintwar';

/** Um assento humano numa partida com vários jogadores. */
export interface SeatSpec {
  name: string;
  style: number;
  /** carta de potência escolhida (modo Ascensão) */
  power?: PowerId | null;
}

export type VictoryMode = 'dominio' | 'eliminacao' | 'pontos';

export interface MatchSettings {
  mapId: string;
  seed: number;
  bots: number;
  difficulty: Difficulty;
  /** meta de domínio (fração dos territórios jogáveis) */
  dominationShare: number;
  /** limite de tempo em minutos; 0 = sem limite (então só domínio/eliminação) */
  timeLimitMin: number;
  /** aliados somam territórios para a meta de domínio */
  allianceVictory: boolean;
  /** nome do jogador humano; vazio = partida só de bots (simulação) */
  humanName: string;
  /** estilo (pedra/padrão) escolhido pelo jogador humano */
  humanStyle: number;
  /** clássico (padrão) ou Ascensão (cartas de potência) */
  mode?: GameMode;
  /** vários humanos (multijogador); substitui humanName/humanStyle */
  seats?: SeatSpec[];
  /** PaintWar: fração da terra que dá a vitória */
  paintGoal?: number;
  /** PaintWar: quantas tribos neutras */
  tribes?: number;
}

export interface PowerState {
  id: PowerId;
  /** instante em que o decreto fica pronto de novo */
  readyAtS: number;
  /** zonas econômicas especiais (Socialismo de Mercado) */
  zones: number[];
  /** níveis de obra concluídos (Tecnocracia) */
  innovation: number;
  uses: number;
}

export interface EconBreakdown {
  territories: number;
  trade: number;
  buildings: number;
  admin: number;
  routes: number;
  net: number;
  reserveRegen: number;
  reserveCap: number;
}

export interface PlayerState {
  id: string;
  name: string;
  style: number;
  isBot: boolean;
  profile: BotProfileId | null;
  difficulty: Difficulty | null;
  treasury: number;
  /** reserva livre (não estacionada) */
  reserve: number;
  readiness: number;
  capital: number;
  eliminated: boolean;
  eliminatedAtS: number;
  reputation: number;
  allianceCooldownUntilS: number;
  autoDefense: number;
  /** recarga por alvo depois de derrota: índice do território -> tempo */
  failCooldown: Record<number, number>;
  /** recarga das bases aéreas: índice do território -> tempo */
  airCooldown: Record<number, number>;
  fundsSent: Array<{ tS: number; amount: number }>;
  lastFundsTransferS: number;
  econ: EconBreakdown;
  stats: { peakTerritories: number; won: number; lost: number; built: number };
  /** próximo instante em que o bot decide (só bots) */
  botNextS: number;
  botMemory: Record<string, number>;
  /** recargas genéricas (propostas recusadas etc.): chave -> tempo */
  cooldowns: Record<string, number>;
  /** carta de potência (modo Ascensão) */
  power: PowerState | null;
  /** efeitos temporários (lei marcial, sanções...): chave -> fim */
  effects: Record<string, number>;
}

export interface Construction {
  toLevel: number;
  elapsed: number;
  duration: number;
  paid: number;
}

export interface BuildingSlot {
  level: number;
  work: Construction | null;
}

export interface TerritoryState {
  owner: number; // índice do jogador ou -1
  pop: number; // milhões
  popCap: number;
  stability: number;
  infra: number;
  /** reserva local estacionada (ou resistência neutra) */
  guard: number;
  capital: boolean;
  /** momento da última troca de dono */
  changedAtS: number;
  buildings: Partial<Record<BuildingType, BuildingSlot>>;
}

export type DisputeStatus = 'preparing' | 'active' | 'attacker_won' | 'defender_won' | 'cancelled' | 'truce';

export interface Arrival {
  side: 'attack' | 'defense';
  player: number;
  amount: number;
  arriveS: number;
  transferId: string;
}

export interface DisputeState {
  id: string;
  attacker: number;
  defender: number;
  target: number;
  sectorId: string;
  /** território próprio do atacante que toca o setor */
  from: number;
  /** ponto de mobilização de onde a reserva partiu */
  origin: number;
  status: DisputeStatus;
  committed: number;
  /** força efetiva atual de cada lado */
  attack: number;
  defense: number;
  attack0: number;
  defense0: number;
  /** multiplicadores aplicados (para explicar o resultado) */
  attackMult: number;
  defenseMult: number;
  /** força bruta que chegou de cada lado (sem multiplicadores) */
  attackIn: number;
  defenseIn: number;
  /** pontos de perda por segundo em cada lado */
  rate: number;
  prepEndS: number;
  startS: number;
  endS: number;
  pending: Arrival[];
  supporters: number[];
  /** decomposição da resistência inicial: própria, reserva local, respostas */
  defenseParts: { local: number; guard: number; response: number };
  explain: string[];
  defenderNotified: boolean;
  /** resistência comprada com investimento em estabilidade (bruta) */
  invested: number;
}

export type TransferKind = 'reserve' | 'funds' | 'ally_funds' | 'support' | 'mobilize';

export interface TransferState {
  id: string;
  owner: number;
  kind: TransferKind;
  amount: number;
  from: number;
  to: number;
  /** pontos (x,y) do trajeto para desenhar o marcador */
  path: number[];
  /** territórios atravessados (para detectar interrupções) */
  via: number[];
  mode: 'land' | 'sea' | 'air' | 'mixed';
  departS: number;
  arriveS: number;
  status: 'moving' | 'arrived' | 'blocked';
  recipient: number;
  disputeId: string;
  side: 'attack' | 'defense' | '';
}

export interface TradeRouteState {
  id: string;
  a: number; // território
  b: number;
  ownerA: number;
  ownerB: number;
  via: number[];
  path: number[];
  mode: 'land' | 'sea' | 'mixed';
  length: number;
  status: 'active' | 'blocked';
  blockedReason: string;
  value: number; // tesouro/s para cada ponta
  createdS: number;
}

export interface AllianceState {
  id: string;
  members: [number, number];
  status: 'active' | 'ending';
  createdS: number;
  endsS: number;
  sharedVision: boolean;
}

export interface TreatyState {
  id: string;
  kind: 'nap' | 'truce';
  members: [number, number];
  startS: number;
  endS: number;
}

export type ProposalKind = 'alliance' | 'nap' | 'truce' | 'funds_request' | 'support_request';

export interface ProposalState {
  id: string;
  kind: ProposalKind;
  from: number;
  to: number;
  createdS: number;
  expiresS: number;
  durationS: number;
  amount: number;
  disputeId: string;
}

export type EventKind =
  | 'start'
  | 'build'
  | 'built'
  | 'dispute_start'
  | 'dispute_won'
  | 'dispute_lost'
  | 'dispute_cancel'
  | 'defense'
  | 'transfer'
  | 'blocked'
  | 'trade'
  | 'diplomacy'
  | 'alliance'
  | 'treaty'
  | 'eliminated'
  | 'victory'
  | 'economy';

export interface GameEvent {
  id: number;
  tS: number;
  kind: EventKind;
  text: string;
  players: number[];
  territory: number;
  /** destaque na interface (afeta o jogador humano) */
  important: boolean;
}

export interface WinnerInfo {
  mode: VictoryMode;
  players: number[];
  atS: number;
  reason: string;
}

export interface GameState {
  version: 1;
  mapId: string;
  tick: number;
  timeS: number;
  phase: 'spawn' | 'running' | 'ended';
  settings: MatchSettings;
  rng: number;
  nextId: number;
  players: PlayerState[];
  /** índice do jogador humano ou -1 */
  human: number;
  terr: TerritoryState[];
  disputes: DisputeState[];
  transfers: TransferState[];
  tradeRoutes: TradeRouteState[];
  alliances: AllianceState[];
  treaties: TreatyState[];
  proposals: ProposalState[];
  events: GameEvent[];
  eventSeq: number;
  winner: WinnerInfo | null;
  domination: { players: number[]; sinceS: number } | null;
  /** registro das decisões dos bots, com o motivo */
  botLog: BotLogEntry[];
}

export interface BotLogEntry {
  tS: number;
  player: number;
  text: string;
}
