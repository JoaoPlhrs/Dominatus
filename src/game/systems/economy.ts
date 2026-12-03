// Economia por tick: renda, manutenção, reserva, prontidão, população,
// estabilidade e infraestrutura.
import { BUILDINGS, effectAt } from '../config/buildings';
import { RULES } from '../config/rules';
import { clamp, type Game } from '../engine/core';
import type { EconBreakdown } from '../state/types';
import { hasPower, mod, tradeMult } from './powers';
import { adminCost, buildingUpkeep, level, neutralGuard, popCapOf, readinessRegen, reserveInfo, stabilityTarget, territoryIncome } from './formulas';

export function emptyEcon(): EconBreakdown {
  return { territories: 0, trade: 0, buildings: 0, admin: 0, routes: 0, net: 0, reserveRegen: 0, reserveCap: 0 };
}

/** Recalcula a decomposição econômica de cada facção (por segundo). */
export function computeEcon(game: Game): void {
  const s = game.state;
  const n = s.players.length;
  const terrIncome = new Float64Array(n);
  const upkeep = new Float64Array(n);
  const count = new Int32Array(n);
  for (const t of game.map.playable) {
    const st = s.terr[t];
    if (st.owner < 0) continue;
    terrIncome[st.owner] += territoryIncome(game, t).total;
    upkeep[st.owner] += buildingUpkeep(st);
    count[st.owner]++;
  }
  const trade = new Float64Array(n);
  const routeUpkeep = new Float64Array(n);
  for (const r of s.tradeRoutes) {
    routeUpkeep[r.ownerA] += RULES.trade.upkeep;
    if (r.status !== 'active') continue;
    trade[r.ownerA] += r.value * tradeMult(game, r.ownerA);
    if (r.ownerB !== r.ownerA) trade[r.ownerB] += r.value * tradeMult(game, r.ownerB);
    else trade[r.ownerA] += r.value * 0.5 * tradeMult(game, r.ownerA); // rota interna: as duas pontas são suas
  }
  for (let p = 0; p < n; p++) {
    const pl = s.players[p];
    if (pl.eliminated) { pl.econ = emptyEcon(); continue; }
    const admin = adminCost(count[p], game.map.unitScale) * mod(game, p, 'admin');
    const ri = reserveInfo(game, p);
    pl.econ = {
      territories: terrIncome[p],
      trade: trade[p],
      buildings: upkeep[p],
      admin,
      routes: routeUpkeep[p],
      net: terrIncome[p] + trade[p] - upkeep[p] - admin - routeUpkeep[p],
      reserveRegen: ri.regen,
      reserveCap: ri.cap,
    };
  }
}

export function stepEconomy(game: Game, dt: number, inDispute: Set<number>): void {
  const s = game.state;
  const R = RULES;
  // tesouro, reserva e prontidão
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    if (pl.eliminated) continue;
    pl.treasury += pl.econ.net * dt;
    const ri = reserveInfo(game, p);
    const fill = ri.cap > 0 ? ri.total / ri.cap : 1;
    const slow = fill >= 1 ? 0 : 1 - Math.pow(fill, R.reserve.nearCapExp);
    pl.reserve += ri.regen * Math.max(0, slow) * dt;
    if (ri.total > ri.cap && pl.reserve > 0) {
      // acima do limite (ex.: perdeu territórios): a reserva livre escoa devagar
      pl.reserve = Math.max(0, pl.reserve - Math.min(pl.reserve, (ri.total - ri.cap) * 0.05 * dt));
    }
    pl.readiness = Math.min(1, pl.readiness + readinessRegen(game, p) * dt);
  }
  // territórios
  const counts = new Int32Array(s.players.length);
  for (const t of game.map.playable) if (s.terr[t].owner >= 0) counts[s.terr[t].owner]++;
  for (const t of game.map.playable) {
    const st = s.terr[t];
    const info = game.map.territories[t];
    // estabilidade
    const target = stabilityTarget(game, t, st.owner >= 0 ? counts[st.owner] : 0);
    if (inDispute.has(t)) {
      const shield = effectAt(BUILDINGS.city_defense.effects.stabilityShield, level(st, 'city_defense'));
      const welfare = hasPower(game, st.owner, 'bem_estar') ? 0.5 : 1;
      st.stability -= R.stability.disputeLossPerS * (1 - shield) * welfare * dt;
    } else if (st.stability < target) {
      st.stability = Math.min(target, st.stability + R.stability.recovery * dt);
    } else if (st.stability > target) {
      st.stability = Math.max(target, st.stability - R.stability.recovery * 0.5 * dt);
    }
    if (st.owner >= 0 && s.players[st.owner].treasury < 0 && !hasPower(game, st.owner, 'bem_estar')) st.stability -= R.economy.deficitStabilityLoss * dt;
    st.stability = clamp(st.stability, 0, 100);
    // população (logística)
    st.popCap = popCapOf(game, t);
    const growthBonus = (1 + effectAt(BUILDINGS.urban_center.effects.growth, level(st, 'urban_center'))) * (st.owner >= 0 ? mod(game, st.owner, 'popGrowth') : 1);
    const stabF = 0.3 + (0.7 * st.stability) / 100;
    if (st.pop < st.popCap) {
      st.pop += R.population.growth * growthBonus * stabF * st.pop * (1 - st.pop / st.popCap) * dt;
    } else {
      st.pop = Math.max(st.popCap, st.pop - st.pop * 0.004 * dt);
    }
    if (st.pop < 0.01) st.pop = 0.01;
    // infraestrutura
    if (st.owner >= 0) {
      const perMin = R.infrastructure.naturalPerMin
        + effectAt(BUILDINGS.urban_center.effects.infraGrowth, level(st, 'urban_center'))
        + effectAt(BUILDINGS.commercial_hub.effects.infraGrowth, level(st, 'commercial_hub'));
      st.infra = Math.min(R.infrastructure.max, st.infra + (perMin / 60) * dt * (st.stability / 100));
    } else if (!inDispute.has(t)) {
      // neutros recuperam a própria resistência devagar
      const g = neutralGuard(info.popM);
      if (st.guard < g) st.guard = Math.min(g, st.guard + R.guard.neutralRegenPerS * dt);
    }
  }
}

export interface BuyReservePreview { ok: boolean; reason: string; cost: number; max: number; perPoint: number }

/** Custo de mobilização paga (tesouro → reserva livre), mais caro perto do limite. */
export function buyReserveCost(game: Game, p: number, amount: number): number {
  const ri = reserveInfo(game, p);
  const mid = (ri.total + amount / 2) / Math.max(1, ri.cap);
  return Math.ceil(amount * RULES.reserve.buyBase * (1 + RULES.reserve.buyFillK * mid * mid) * mod(game, p, 'buyReserve'));
}

export function previewBuyReserve(game: Game, p: number, amount: number): BuyReservePreview {
  const pl = game.state.players[p];
  const ri = reserveInfo(game, p);
  const max = Math.max(0, Math.floor(ri.cap - ri.total));
  const perPoint = buyReserveCost(game, p, 1);
  if (max < 1) return { ok: false, reason: 'A reserva já está no limite.', cost: 0, max, perPoint };
  if (!(amount >= 1)) return { ok: false, reason: 'Escolha uma quantidade.', cost: 0, max, perPoint };
  const cost = buyReserveCost(game, p, amount);
  if (amount > max) return { ok: false, reason: `Máximo agora: ${Math.floor(max)} (limite de reserva).`, cost, max, perPoint };
  if (cost > pl.treasury) return { ok: false, reason: 'Tesouro insuficiente.', cost, max, perPoint };
  return { ok: true, reason: '', cost, max, perPoint };
}

export function buyReserve(game: Game, p: number, amount: number): { ok: true } | { ok: false; reason: string } {
  const pv = previewBuyReserve(game, p, amount);
  if (!pv.ok) return { ok: false, reason: pv.reason };
  const pl = game.state.players[p];
  pl.treasury -= pv.cost;
  pl.reserve += amount;
  return { ok: true };
}
