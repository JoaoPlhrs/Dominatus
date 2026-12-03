// Troca de dono de territórios, mudança de capital e eliminação de facções.
import { BUILDINGS, effectAt, type BuildingType } from '../config/buildings';
import { RULES } from '../config/rules';
import { clamp, countOwned, fmt, logEvent, ownedBy, playerName, territoryName, type Game } from '../engine/core';
import type { DisputeState } from '../state/types';
import { attackerRemainder } from './disputes';
import { guardCap, level } from './formulas';
import { mod, plunder } from './powers';

/** Troca o dono de um território depois de uma disputa vencida. */
export function conquer(game: Game, t: number, newOwner: number, d: DisputeState | null): void {
  const s = game.state;
  const st = s.terr[t];
  const prev = st.owner;
  const info = game.map.territories[t];
  const popShield = effectAt(BUILDINGS.city_defense.effects.popShield, level(st, 'city_defense'));

  st.owner = newOwner;
  st.changedAtS = s.timeS;
  st.pop = Math.max(0.01, st.pop * (1 - RULES.population.conquestLoss * (1 - popShield)));
  st.infra = Math.max(0, st.infra - RULES.infrastructure.conquestLoss);
  st.stability = clamp(RULES.stability.afterConquest + mod(game, newOwner, 'afterConquest'), 0, 100);
  const loot = newOwner >= 0 && prev >= 0 ? plunder(game, newOwner, t) : 0;
  if (loot > 0) s.players[newOwner].treasury += loot;
  st.guard = 0;
  // construções perdem um nível; obras em andamento se perdem
  for (const [type, slot] of Object.entries(st.buildings)) {
    if (!slot) continue;
    slot.work = null;
    slot.level -= 1;
    if (slot.level <= 0) delete st.buildings[type as BuildingType];
  }

  // a reserva que sobrou da disputa ocupa o território
  if (d && newOwner >= 0) {
    const rem = attackerRemainder(d);
    const put = Math.min(guardCap(game, t), rem * RULES.dispute.occupationShare);
    st.guard = put;
    s.players[newOwner].reserve += rem - put;
    s.players[newOwner].stats.won += 1;
  }
  if (prev >= 0) s.players[prev].stats.lost += 1;

  // rotas com ponta neste território deixam de existir se o novo dono não é o mesmo
  s.tradeRoutes = s.tradeRoutes.filter((r) => {
    if (r.a !== t && r.b !== t) return true;
    logEvent(game, 'trade', `Rota comercial ${territoryName(game, r.a)}–${territoryName(game, r.b)} desfeita: ${info.name} mudou de mãos.`, [r.ownerA, r.ownerB]);
    return false;
  });

  const how = d
    ? `${d.explain.join(' ')} Restaram ${fmt(attackerRemainder(d))} de força; ${fmt(st.guard)} ficaram como reserva local.`
    : '';
  const lootText = loot > 0 ? ` Saque: +${fmt(loot)} de tesouro.` : '';
  logEvent(
    game,
    'dispute_won',
    `${playerName(game, newOwner)} passou a controlar ${info.name}${prev >= 0 ? `, antes de ${playerName(game, prev)}` : ''}. ${how}${lootText}`.trim(),
    [newOwner, prev].filter((x) => x >= 0),
    t,
  );

  if (prev >= 0) {
    if (st.capital) {
      st.capital = false;
      relocateCapital(game, prev);
    }
    if (countOwned(game, prev) === 0) eliminate(game, prev, newOwner);
  }
  if (newOwner >= 0) {
    const n = countOwned(game, newOwner);
    const pl = s.players[newOwner];
    if (n > pl.stats.peakTerritories) pl.stats.peakTerritories = n;
  }
}

function relocateCapital(game: Game, p: number): void {
  const s = game.state;
  const own = ownedBy(game, p);
  if (!own.length) return;
  let best = own[0];
  for (const t of own) if (s.terr[t].pop > s.terr[best].pop) best = t;
  s.terr[best].capital = true;
  s.players[p].capital = best;
  for (const t of own) s.terr[t].stability = clamp(s.terr[t].stability - 8, 0, 100);
  logEvent(game, 'economy', `${playerName(game, p)} perdeu a capital e reorganizou o governo em ${territoryName(game, best)} (estabilidade −8 em todos os territórios).`, [p], best);
}

export function eliminate(game: Game, p: number, by: number): void {
  const s = game.state;
  const pl = s.players[p];
  if (pl.eliminated) return;
  pl.eliminated = true;
  pl.eliminatedAtS = s.timeS;
  pl.reserve = 0;
  pl.capital = -1;
  for (const d of s.disputes) {
    if (d.attacker === p && (d.status === 'preparing' || d.status === 'active')) {
      d.status = 'cancelled';
      d.endS = s.timeS;
    }
  }
  for (const tr of s.transfers) if (tr.owner === p && tr.status === 'moving') tr.status = 'blocked';
  s.alliances = s.alliances.filter((a) => !a.members.includes(p));
  s.treaties = s.treaties.filter((a) => !a.members.includes(p));
  s.proposals = s.proposals.filter((x) => x.from !== p && x.to !== p);
  s.tradeRoutes = s.tradeRoutes.filter((r) => r.ownerA !== p && r.ownerB !== p);
  logEvent(game, 'eliminated', `${pl.name} foi eliminada${by >= 0 ? ` por ${playerName(game, by)}` : ''}.`, [p, by].filter((x) => x >= 0));
}
