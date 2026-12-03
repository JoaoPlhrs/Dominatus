// Construções: prévia, início, melhoria, cancelamento, desmonte e progresso.
import { BUILDINGS, BUILDING_LIMITS, effectAt, type BuildingType } from '../config/buildings';
import { fail, fmt, logEvent, ok, plural, territoryName, type Game, type Result } from '../engine/core';
import { buildCost, level, territoryIncome } from './formulas';
import { mod, onBuilt } from './powers';

export interface BuildPreview {
  ok: boolean;
  reason: string;
  type: BuildingType;
  toLevel: number;
  cost: number;
  timeS: number;
  upkeep: number;
  /** variação de manutenção em relação ao nível atual */
  upkeepDelta: number;
  effect: string;
  /** segundos para o ganho de renda pagar a obra (só construções de renda) */
  paybackS: number | null;
}

function effectText(type: BuildingType, lv: number): string {
  const e = BUILDINGS[type].effects;
  const pct = (x: number) => `+${Math.round(x * 100)}%`;
  switch (type) {
    case 'urban_center':
      return `Capacidade populacional ${pct(effectAt(e.popCap, lv))}, crescimento ${pct(effectAt(e.growth, lv))}, renda ${pct(effectAt(e.income, lv))}.`;
    case 'land_base':
      return `Reserva máxima +${effectAt(e.reserveCap, lv)}, geração de reserva ${pct(effectAt(e.reserveRegen, lv))}, prontidão ${pct(effectAt(e.readinessRegen, lv))}. Disputas que partem daqui: ${pct(effectAt(e.connection, lv))}.`;
    case 'air_base':
      return `Ligação rápida até ${Math.round(effectAt(e.airRange, lv) * 100)}% da largura do mapa, recarga de ${effectAt(e.airCooldownS, lv)} s.`;
    case 'naval_base':
      return `Libera travessias marítimas. Velocidade no mar ${pct(effectAt(e.seaSpeed, lv))}, valor das rotas ${pct(effectAt(e.tradeValue, lv))}.`;
    case 'city_defense':
      return `Resistência ${pct(effectAt(e.defense, lv))}; evita ${Math.round(effectAt(e.stabilityShield, lv) * 100)}% da perda de estabilidade em disputas.`;
    case 'commercial_hub':
      return `Renda local ${pct(effectAt(e.income, lv))}, ${plural(effectAt(e.tradeSlots, lv), 'vaga', 'vagas')} de rota comercial, valor das rotas ${pct(effectAt(e.tradeValue, lv))}.`;
  }
}

export function previewBuild(game: Game, p: number, t: number, type: BuildingType): BuildPreview {
  const s = game.state;
  const rule = BUILDINGS[type];
  const st = s.terr[t];
  const info = game.map.territories[t];
  const cur = level(st, type);
  const toLevel = cur + 1;
  const base: BuildPreview = { ok: false, reason: '', type, toLevel, cost: 0, timeS: 0, upkeep: 0, upkeepDelta: 0, effect: '', paybackS: null };
  if (!info?.playable) return { ...base, reason: 'Território inválido.' };
  if (st.owner !== p) return { ...base, reason: 'Só é possível construir em território próprio.' };
  if (rule.coastalOnly && !info.coastal) return { ...base, reason: 'Exige território costeiro.' };
  if (st.buildings[type]?.work) return { ...base, reason: 'Já há uma obra em andamento aqui.' };
  if (toLevel > rule.levels.length) return { ...base, reason: 'Nível máximo atingido.' };
  const types = Object.entries(st.buildings).filter(([, v]) => v && (v.level > 0 || v.work)).map(([k]) => k);
  if (cur === 0 && types.length >= BUILDING_LIMITS.perTerritory) {
    return { ...base, reason: `Limite de ${BUILDING_LIMITS.perTerritory} tipos de construção por território.` };
  }
  if (s.disputes.some((d) => d.target === t && d.status === 'active')) return { ...base, reason: 'Território em disputa.' };
  const cost = buildCost(game, p, type, toLevel);
  const lvl = rule.levels[toLevel - 1];
  const prevUpkeep = cur > 0 ? rule.levels[cur - 1].upkeep : 0;
  let paybackS: number | null = null;
  if (type === 'commercial_hub' || type === 'urban_center') {
    const now = territoryIncome(game, t);
    const e = rule.effects.income!;
    const gain = now.total / now.buildings * (effectAt(e, toLevel) - effectAt(e, cur)) - (lvl.upkeep - prevUpkeep);
    paybackS = gain > 0 ? cost / gain : null;
  }
  const res: BuildPreview = {
    ...base,
    ok: true,
    cost,
    timeS: Math.round(lvl.timeS * mod(game, p, 'buildTime')),
    upkeep: lvl.upkeep,
    upkeepDelta: lvl.upkeep - prevUpkeep,
    effect: effectText(type, toLevel),
    paybackS,
  };
  if (s.players[p].treasury < cost) return { ...res, ok: false, reason: `Tesouro insuficiente: faltam ${fmt(cost - s.players[p].treasury)}.` };
  return res;
}

export function startBuild(game: Game, p: number, t: number, type: BuildingType): Result {
  const pv = previewBuild(game, p, t, type);
  if (!pv.ok) return fail(pv.reason);
  const s = game.state;
  const st = s.terr[t];
  s.players[p].treasury -= pv.cost;
  const slot = st.buildings[type] ?? { level: 0, work: null };
  slot.work = { toLevel: pv.toLevel, elapsed: 0, duration: pv.timeS, paid: pv.cost };
  st.buildings[type] = slot;
  logEvent(game, 'build', `${s.players[p].name} começou ${BUILDINGS[type].name}${pv.toLevel > 1 ? ` (nível ${roman(pv.toLevel)})` : ''} em ${territoryName(game, t)}.`, [p], t);
  return ok();
}

export function cancelBuild(game: Game, p: number, t: number, type: BuildingType): Result {
  const s = game.state;
  const st = s.terr[t];
  if (st.owner !== p) return fail('Território não é seu.');
  const slot = st.buildings[type];
  if (!slot?.work) return fail('Não há obra para cancelar.');
  s.players[p].treasury += slot.work.paid * BUILDING_LIMITS.cancelRefund;
  slot.work = null;
  if (slot.level <= 0) delete st.buildings[type];
  return ok();
}

export function demolish(game: Game, p: number, t: number, type: BuildingType): Result {
  const s = game.state;
  const st = s.terr[t];
  if (st.owner !== p) return fail('Território não é seu.');
  const slot = st.buildings[type];
  if (!slot || slot.level <= 0) return fail('Não há construção para desmontar.');
  if (slot.work) return fail('Cancele a obra em andamento antes.');
  const refund = BUILDINGS[type].levels[slot.level - 1].cost * 0.25;
  s.players[p].treasury += refund;
  slot.level -= 1;
  if (slot.level <= 0) delete st.buildings[type];
  return ok();
}

export function stepConstruction(game: Game, dt: number): void {
  const s = game.state;
  for (const t of game.map.playable) {
    const st = s.terr[t];
    if (st.owner < 0) continue;
    const broke = s.players[st.owner].treasury < 0;
    for (const [type, slot] of Object.entries(st.buildings)) {
      if (!slot?.work) continue;
      if (broke) continue; // obras param com o tesouro negativo
      slot.work.elapsed += dt;
      if (slot.work.elapsed >= slot.work.duration) {
        slot.level = slot.work.toLevel;
        slot.work = null;
        s.players[st.owner].stats.built += 1;
        onBuilt(game, st.owner);
        logEvent(game, 'built', `${BUILDINGS[type as BuildingType].name}${slot.level > 1 ? ` ${roman(slot.level)}` : ''} pronto em ${territoryName(game, t)}.`, [st.owner], t);
      }
    }
  }
}

export function roman(n: number): string {
  return ['', 'I', 'II', 'III', 'IV', 'V'][n] ?? String(n);
}
