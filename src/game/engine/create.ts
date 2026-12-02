// Criação de partidas: facções, estado inicial dos territórios, escolha do
// território inicial e posições espaçadas para os bots.
import { BOT_PROFILE_IDS } from '../config/bots';
import { FACTION_NAMES, FACTION_STYLES } from '../config/factions';
import { RULES } from '../config/rules';
import type { GameMap } from '../map/graph';
import type { GameState, MatchSettings, PlayerState, TerritoryState } from '../state/types';
import { emptyEcon, computeEcon } from '../systems/economy';
import { neutralGuard, popCapOf } from '../systems/formulas';
import { fail, logEvent, ok, rand, territoryName, type Game, type Result } from './core';

function makePlayer(i: number, name: string, style: number, isBot: boolean, settings: MatchSettings, profile: PlayerState['profile']): PlayerState {
  return {
    id: `f${i}`,
    name,
    style,
    isBot,
    profile,
    difficulty: isBot ? settings.difficulty : null,
    treasury: RULES.start.treasury,
    reserve: RULES.start.reserve,
    readiness: 1,
    capital: -1,
    eliminated: false,
    eliminatedAtS: 0,
    reputation: 0,
    allianceCooldownUntilS: 0,
    autoDefense: RULES.dispute.defaultAutoDefense,
    failCooldown: {},
    airCooldown: {},
    fundsSent: [],
    lastFundsTransferS: -999,
    econ: emptyEcon(),
    stats: { peakTerritories: 0, won: 0, lost: 0, built: 0 },
    botNextS: 0,
    botMemory: {},
    cooldowns: {},
  };
}

export function createGame(map: GameMap, settings: MatchSettings): Game {
  const humanStyle = Math.max(0, Math.min(FACTION_STYLES.length - 1, settings.humanStyle | 0));
  const state: GameState = {
    version: 1,
    mapId: map.id,
    tick: 0,
    timeS: 0,
    phase: 'spawn',
    settings: { ...settings, humanStyle },
    rng: settings.seed | 0 || 1,
    nextId: 0,
    players: [],
    human: -1,
    terr: [],
    disputes: [],
    transfers: [],
    tradeRoutes: [],
    alliances: [],
    treaties: [],
    proposals: [],
    events: [],
    eventSeq: 0,
    winner: null,
    domination: null,
    botLog: [],
  };
  const game: Game = { map, state };

  // facções
  const styles = FACTION_STYLES.map((_, i) => i);
  if (settings.humanName) {
    state.players.push(makePlayer(0, settings.humanName.slice(0, 28), humanStyle, false, settings, null));
    state.human = 0;
    styles.splice(styles.indexOf(humanStyle), 1);
  }
  // ordem dos estilos e perfis dos bots depende da semente
  for (let i = styles.length - 1; i > 0; i--) {
    const j = Math.floor(rand(state) * (i + 1));
    [styles[i], styles[j]] = [styles[j], styles[i]];
  }
  const profiles = [...BOT_PROFILE_IDS];
  for (let i = profiles.length - 1; i > 0; i--) {
    const j = Math.floor(rand(state) * (i + 1));
    [profiles[i], profiles[j]] = [profiles[j], profiles[i]];
  }
  const bots = Math.max(1, Math.min(FACTION_STYLES.length - state.players.length, settings.bots));
  for (let b = 0; b < bots; b++) {
    const style = styles[b];
    const pl = makePlayer(state.players.length, FACTION_NAMES[style], style, true, settings, profiles[b % profiles.length]);
    state.players.push(pl);
  }

  // territórios
  const startInfra = RULES.infrastructure.startByIncome;
  state.terr = map.territories.map((info): TerritoryState => ({
    owner: -1,
    pop: 0,
    popCap: 0,
    stability: RULES.stability.targetNeutral,
    infra: startInfra[Math.min(startInfra.length, Math.max(1, info.incomeGroup || 3)) - 1],
    guard: info.playable ? neutralGuard(info.popM) : 0,
    capital: false,
    changedAtS: 0,
    buildings: {},
  }));
  for (const t of map.playable) {
    const st = state.terr[t];
    st.popCap = popCapOf(game, t);
    st.pop = st.popCap * RULES.start.popShare;
  }

  if (state.human < 0) startMatch(game);
  return game;
}

function claim(game: Game, p: number, t: number): void {
  const s = game.state;
  const st = s.terr[t];
  const pl = s.players[p];
  st.owner = p;
  st.capital = true;
  st.stability = RULES.start.stability;
  st.guard = RULES.start.guard;
  st.changedAtS = s.timeS;
  pl.capital = t;
  pl.stats.peakTerritories = 1;
}

export function checkStart(game: Game, t: number): string {
  const info = game.map.territories[t];
  if (!info?.playable) return 'Escolha um território jogável.';
  if (game.state.terr[t].owner >= 0) return 'Território já ocupado.';
  if (!game.map.links[t].length) return 'Este território não tem ligação com nenhum outro.';
  return '';
}

/** O jogador humano escolhe onde começar; em seguida os bots se posicionam. */
export function chooseStart(game: Game, p: number, t: number): Result {
  const s = game.state;
  if (s.phase !== 'spawn') return fail('A partida já começou.');
  if (p !== s.human) return fail('Só o jogador humano escolhe agora.');
  const why = checkStart(game, t);
  if (why) return fail(why);
  claim(game, p, t);
  startMatch(game);
  return ok();
}

/** Sugere um bom território inicial (população média, várias fronteiras). */
export function suggestStart(game: Game): number {
  const c = candidates(game);
  if (!c.length) return game.map.playable[0];
  const s = game.state;
  let best = c[0], bestScore = -Infinity;
  for (const t of c) {
    const sc = startScore(game, t) + rand(s) * 0.8;
    if (sc > bestScore) { bestScore = sc; best = t; }
  }
  return best;
}

function landDegree(game: Game, t: number): number {
  return game.map.links[t].filter((l) => !l.sea).length;
}

function candidates(game: Game): number[] {
  const s = game.state;
  const free = game.map.playable.filter((t) => s.terr[t].owner < 0 && game.map.links[t].length > 0);
  const good = free.filter((t) => landDegree(game, t) >= 2);
  return good.length >= 12 ? good : free;
}

function startScore(game: Game, t: number): number {
  const info = game.map.territories[t];
  // evita os extremos: nem os mais populosos, nem desertos
  const pop = Math.log10(info.popM + 0.05);
  return -Math.abs(pop - 0.7) + Math.min(4, landDegree(game, t)) * 0.15;
}

/** Distância em saltos de todos os territórios até o conjunto `from`. */
function hops(game: Game, from: number[]): Int32Array {
  const n = game.map.territories.length;
  const d = new Int32Array(n).fill(1 << 20);
  const q: number[] = [];
  for (const t of from) { d[t] = 0; q.push(t); }
  for (let i = 0; i < q.length; i++) {
    const u = q[i];
    for (const l of game.map.links[u]) if (d[l.to] > d[u] + 1) { d[l.to] = d[u] + 1; q.push(l.to); }
  }
  return d;
}

function placeBots(game: Game): void {
  const s = game.state;
  const bots = s.players.map((p, i) => (p.isBot && p.capital < 0 ? i : -1)).filter((i) => i >= 0);
  const taken = game.map.playable.filter((t) => s.terr[t].owner >= 0);
  const total = bots.length + taken.length;
  // espaçamento desejado depende do tamanho do mapa
  let minSep = Math.max(2, Math.min(5, Math.floor(Math.sqrt(game.map.playable.length / Math.max(1, total)) * 1.3)));
  for (const p of bots) {
    for (;;) {
      const dist = hops(game, taken);
      const pool = candidates(game).filter((t) => dist[t] >= minSep);
      if (!pool.length) {
        if (minSep <= 1) return;
        minSep -= 1;
        continue;
      }
      let best = pool[0], bestScore = -Infinity;
      for (const t of pool) {
        const sc = startScore(game, t) + Math.min(dist[t], 8) * 0.05 + rand(s) * 1.2;
        if (sc > bestScore) { bestScore = sc; best = t; }
      }
      claim(game, p, best);
      taken.push(best);
      break;
    }
  }
}

export function startMatch(game: Game): void {
  const s = game.state;
  placeBots(game);
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    if (pl.capital < 0) { pl.eliminated = true; continue; }
    // decisões dos bots começam escalonadas
    pl.botNextS = 1 + rand(s) * 2;
  }
  s.phase = 'running';
  computeEcon(game);
  const human = s.human >= 0 ? s.players[s.human] : null;
  logEvent(
    game,
    'start',
    human
      ? `${human.name} começa em ${territoryName(game, human.capital)}. ${s.players.length - 1} facções rivais disputam ${game.map.name}.`
      : `${s.players.length} facções disputam ${game.map.name}.`,
    human ? [s.human] : [],
    human ? human.capital : -1,
  );
}
