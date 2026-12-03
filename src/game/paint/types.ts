// Estado do modo PaintWar. Como no modo clássico, é dado puro (mais um
// Int16Array com o dono de cada célula), para copiar, salvar e enviar.
import type { Difficulty } from '../config/bots';

export type PaintKind = 'human' | 'bot' | 'tribe';
export type PaintBuildingKind = 'cidade' | 'fabrica' | 'forte' | 'porto';

export interface PaintSeat {
  name: string;
  style: number;
}

export interface PaintSettings {
  mapId: string;
  seed: number;
  /** facções do computador (além dos humanos) */
  bots: number;
  /** tribos neutras: povos que só crescem e se defendem */
  tribes: number;
  difficulty: Difficulty;
  /** fração da terra que dá a vitória */
  goal: number;
  /** limite de tempo em minutos; 0 = sem limite */
  timeLimitMin: number;
  humanName: string;
  humanStyle: number;
  /** vários humanos (online); substitui humanName/humanStyle */
  seats?: PaintSeat[];
}

export interface PaintPlayer {
  name: string;
  /** estilo da facção (cor e padrão); nas tribos, o tom de cinza */
  style: number;
  kind: PaintKind;
  troops: number;
  gold: number;
  /** células de terra que a facção pinta */
  cells: number;
  spawned: boolean;
  spawnCell: number;
  alive: boolean;
  eliminatedAtS: number;
  /** usos da bomba de solvente (o preço sobe a cada uso) */
  solvent: number;
  solventReadyS: number;
  peakCells: number;
  /** células tomadas de outras facções */
  taken: number;
  difficulty: Difficulty | null;
  botNextS: number;
}

export interface PaintAttack {
  id: string;
  p: number;
  /** dono atacado; −1 = terra livre */
  target: number;
  troops: number;
  /** ponto para onde a frente puxa (célula) */
  focus: number;
  /** média das últimas células pintadas (para o rótulo da frente) */
  ax: number;
  ay: number;
  acc: number;
  startS: number;
}

export interface PaintBoat {
  id: string;
  p: number;
  troops: number;
  /** célula de chegada (terra) */
  to: number;
  /** trajeto pela água: células, já simplificado */
  path: number[];
  departS: number;
  arriveS: number;
}

export interface PaintBomb {
  id: string;
  p: number;
  from: number;
  to: number;
  departS: number;
  arriveS: number;
}

export interface PaintBuilding {
  id: string;
  kind: PaintBuildingKind;
  p: number;
  cell: number;
}

export interface PaintEvent {
  id: number;
  tS: number;
  text: string;
  players: number[];
  /** célula de referência (para levar a câmera); −1 = nenhuma */
  cell: number;
}

export interface PaintWinner {
  players: number[];
  atS: number;
  reason: string;
}

export interface PaintState {
  version: 1;
  mode: 'paintwar';
  mapId: string;
  tick: number;
  timeS: number;
  phase: 'spawn' | 'running' | 'ended';
  settings: PaintSettings;
  rng: number;
  nextId: number;
  players: PaintPlayer[];
  /** jogador humano deste aparelho (−1 = nenhum) */
  human: number;
  /** dono de cada célula (−1 = livre) */
  own: Int16Array;
  attacks: PaintAttack[];
  boats: PaintBoat[];
  bombs: PaintBomb[];
  buildings: PaintBuilding[];
  events: PaintEvent[];
  eventSeq: number;
  /** até quando ninguém pode atacar outra facção (tribos podem ser atacadas) */
  protectUntilS: number;
  winner: PaintWinner | null;
}
