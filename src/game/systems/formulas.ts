// Fórmulas puras de economia, população, reserva e resistência. Ficam
// separadas dos sistemas para poderem ser testadas e mostradas na interface
// ("por que minha renda é essa?").
import { BUILDINGS, BUILDING_LIMITS, effectAt, type BuildingType } from '../config/buildings';
import { RULES } from '../config/rules';
import type { Game } from '../engine/core';
import type { TerritoryState } from '../state/types';
import { incomeMult, mod, regenMult } from './powers';

export function level(t: TerritoryState, type: BuildingType): number {
  return t.buildings[type]?.level ?? 0;
}

export function popCapOf(game: Game, t: number): number {
  const info = game.map.territories[t];
  const st = game.state.terr[t];
  const p = RULES.population;
  const infraF = p.capInfraMin + ((p.capInfraMax - p.capInfraMin) * st.infra) / 100;
  return info.popM * infraF * (1 + effectAt(BUILDINGS.urban_center.effects.popCap, level(st, 'urban_center')));
}

export interface IncomeParts {
  base: number;
  pop: number;
  econ: number;
  stability: number;
  infra: number;
  buildings: number;
  /** cartas de potência e efeitos temporários */
  power: number;
  total: number;
}

/** Renda de um território (tesouro/s) com a decomposição usada no painel. */
export function territoryIncome(game: Game, t: number): IncomeParts {
  const e = RULES.economy;
  const info = game.map.territories[t];
  const st = game.state.terr[t];
  const base = e.baseIncome / game.map.unitScale;
  const pop = e.popIncomeK * Math.pow(Math.max(0, st.pop), e.popIncomeExp);
  const econ = info.econIndex;
  const stability = e.stabilityFloor + ((1 - e.stabilityFloor) * st.stability) / 100;
  const infra = e.infraFloor + (0.4 * st.infra) / 100;
  const buildings =
    1 +
    effectAt(BUILDINGS.urban_center.effects.income, level(st, 'urban_center')) +
    effectAt(BUILDINGS.commercial_hub.effects.income, level(st, 'commercial_hub'));
  const power = incomeMult(game, t);
  const total = (base + pop) * econ * stability * infra * buildings * power;
  return { base, pop, econ, stability, infra, buildings, power, total };
}

export function adminCost(n: number, unitScale = 1): number {
  const e = RULES.economy;
  const m = Math.max(0, n / unitScale - e.adminFree);
  return e.adminK * Math.pow(m, e.adminExp);
}

export function buildingUpkeep(t: TerritoryState): number {
  let u = 0;
  for (const [type, slot] of Object.entries(t.buildings)) {
    if (!slot || slot.level <= 0) continue;
    u += BUILDINGS[type as BuildingType].levels[slot.level - 1].upkeep;
  }
  return u;
}

export function guardCap(game: Game, t: number): number {
  const g = RULES.guard;
  const st = game.state.terr[t];
  return g.capBase + g.capPopK * Math.sqrt(Math.max(0, st.pop)) + effectAt(BUILDINGS.land_base.effects.guardCap, level(st, 'land_base'));
}

/** Resistência própria do território, sem reserva estacionada. */
export function localResistance(game: Game, t: number): number {
  const g = RULES.guard;
  const st = game.state.terr[t];
  return (g.localBase + g.localPopK * Math.pow(Math.max(0, st.pop), 0.55)) * (0.5 + (0.5 * st.stability) / 100);
}

export function neutralGuard(popM: number): number {
  const g = RULES.guard;
  return g.neutralBase + g.neutralPopK * Math.pow(Math.max(0, popM), 0.55);
}

export interface ReserveInfo {
  cap: number;
  regen: number;
  stationed: number;
  total: number;
}

export function reserveInfo(game: Game, p: number): ReserveInfo {
  const r = RULES.reserve;
  const s = game.state;
  let cap = r.baseCap;
  let regen = r.baseRegen;
  let stationed = 0;
  let regenBonus = 0;
  for (const t of game.map.playable) {
    const st = s.terr[t];
    if (st.owner !== p) continue;
    const sq = Math.sqrt(Math.max(0, st.pop));
    cap += r.capPerTerritory / game.map.unitScale + r.capPopK * sq;
    regen += (r.regenPerTerritory / game.map.unitScale + r.regenPopK * sq) * (0.4 + (0.6 * st.stability) / 100);
    const lb = level(st, 'land_base');
    cap += effectAt(BUILDINGS.land_base.effects.reserveCap, lb);
    regenBonus += effectAt(BUILDINGS.land_base.effects.reserveRegen, lb);
    stationed += st.guard;
  }
  regen *= (1 + Math.min(1.2, regenBonus)) * regenMult(game, p);
  cap *= mod(game, p, 'reserveCap');
  const total = s.players[p].reserve + stationed;
  return { cap, regen, stationed, total };
}

/** Custo de uma construção (nível alvo) para a facção, com o acréscimo por repetição. */
export function buildCost(game: Game, p: number, type: BuildingType, toLevel: number): number {
  const s = game.state;
  let same = 0;
  for (const t of game.map.playable) {
    const st = s.terr[t];
    if (st.owner !== p) continue;
    const slot = st.buildings[type];
    if (slot && (slot.level > 0 || slot.work)) same++;
  }
  const base = BUILDINGS[type].levels[toLevel - 1].cost;
  // a própria construção sendo melhorada não conta como "repetição"
  const repeat = toLevel > 1 ? Math.max(0, same - 1) : same;
  return Math.round(base * (1 + BUILDING_LIMITS.repeatCostStep * repeat) * mod(game, p, 'buildCost'));
}

export function readinessRegen(game: Game, p: number): number {
  let best = 0;
  for (const t of game.map.playable) {
    const st = game.state.terr[t];
    if (st.owner !== p) continue;
    best = Math.max(best, effectAt(BUILDINGS.land_base.effects.readinessRegen, level(st, 'land_base')));
  }
  return RULES.reserve.readinessRegen * (1 + best);
}

/** Penalidade de sobre-extensão no alvo de estabilidade, pelo número de territórios. */
export function sizePenalty(n: number, unitScale = 1): number {
  const S = RULES.stability;
  return Math.min(S.sizePenaltyMax, Math.max(0, n / unitScale - S.sizeFree) * S.sizePenaltyPerTerritory);
}

export function stabilityTarget(game: Game, t: number, ownedCount?: number): number {
  const st = game.state.terr[t];
  if (st.owner < 0) return RULES.stability.targetNeutral;
  let n = ownedCount;
  if (n === undefined) { n = 0; for (const x of game.map.playable) if (game.state.terr[x].owner === st.owner) n++; }
  return RULES.stability.target + (st.capital ? RULES.stability.capitalBonus : 0) + mod(game, st.owner, 'stabilityTarget')
    - sizePenalty(n, game.map.unitScale) * mod(game, st.owner, 'sizePenalty');
}
