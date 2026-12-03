// Efeitos das cartas de potência (modo Ascensão). Os sistemas consultam
// estes ajudantes; sem carta, todos devolvem o valor neutro, então o modo
// clássico não muda em nada.
import { NEUTRAL_MODS, POWERS, POWER_RULES, type PowerId, type PowerMods } from '../config/powers';
import { clamp, countOwned, fail, fmt, logEvent, ok, ownedBy, playerName, relation, territoryName, type Game, type Result } from '../engine/core';
import type { Sector } from '../map/graph';
import type { PlayerState } from '../state/types';
import { conquer } from './territory';
import { guardCap, localResistance, reserveInfo } from './formulas';

export function powerOf(game: Game, p: number): PowerId | null {
  if (p < 0) return null;
  return game.state.players[p]?.power?.id ?? null;
}

export function hasPower(game: Game, p: number, id: PowerId): boolean {
  return powerOf(game, p) === id;
}

/** Modificador de uma carta (valor neutro sem carta). */
export function mod<K extends keyof PowerMods>(game: Game, p: number, key: K): PowerMods[K] {
  const id = powerOf(game, p);
  if (!id) return NEUTRAL_MODS[key];
  const v = POWERS[id].mods[key];
  return (v ?? NEUTRAL_MODS[key]) as PowerMods[K];
}

export function effectUntil(pl: PlayerState, key: string): number {
  return pl.effects?.[key] ?? 0;
}

export function effectOn(game: Game, p: number, key: string): boolean {
  if (p < 0) return false;
  const pl = game.state.players[p];
  return !!pl && game.state.timeS < effectUntil(pl, key);
}

function activeAlliances(game: Game, p: number): number {
  let n = 0;
  for (const a of game.state.alliances) if (a.status === 'active' && a.members.includes(p)) n++;
  return n;
}

/** Multiplicador de renda de um território causado por cartas e efeitos. */
export function incomeMult(game: Game, t: number): number {
  const s = game.state;
  const st = s.terr[t];
  const p = st.owner;
  if (p < 0) return 1;
  const pl = s.players[p];
  let m = mod(game, p, 'income');
  if (effectOn(game, p, 'sancoes')) m *= POWER_RULES.sanctions.income;
  const id = pl.power?.id;
  if (!id) return m;
  if (id === 'mercado' && pl.power!.zones.includes(t)) m *= POWER_RULES.zone.income;
  if (id === 'talassocracia' && game.map.territories[t].coastal) m *= POWER_RULES.coastalIncome;
  if (id === 'liga') m *= 1 + POWER_RULES.league.perAlliance * Math.min(POWER_RULES.league.maxAlliances, activeAlliances(game, p));
  if (id === 'tecnocracia') m *= 1 + POWER_RULES.innovation.income * pl.power!.innovation;
  if (id === 'autocracia' && effectOn(game, p, 'lei_marcial')) m *= POWER_RULES.martialLaw.income;
  return m;
}

/** Valor das rotas comerciais para quem recebe. */
export function tradeMult(game: Game, p: number): number {
  let m = mod(game, p, 'tradeValue');
  if (effectOn(game, p, 'sancoes')) m *= POWER_RULES.sanctions.trade;
  return m;
}

export function regenMult(game: Game, p: number): number {
  let m = mod(game, p, 'reserveRegen');
  const pw = game.state.players[p]?.power;
  if (pw?.id === 'tecnocracia') m *= 1 + POWER_RULES.innovation.regen * pw.innovation;
  return m;
}

/** Força do atacante: carta própria e efeitos do defensor. */
export function powerAttackMult(game: Game, p: number, target: number, sec: Sector): number {
  const s = game.state;
  const st = s.terr[target];
  let m = mod(game, p, 'attack');
  if (st.owner < 0) m *= mod(game, p, 'attackNeutral');
  const id = powerOf(game, p);
  if (id === 'talassocracia' && sec.kind !== 'land') m *= POWER_RULES.landing.attack;
  if (id === 'vanguarda' && st.owner >= 0) {
    if (st.stability < POWER_RULES.agitation.lowStability) m *= POWER_RULES.agitation.attack;
    if (countOwned(game, st.owner) > countOwned(game, p)) m *= POWER_RULES.agitation.vsBigger;
  }
  if (st.owner >= 0 && effectOn(game, st.owner, 'fronteiras')) m *= POWER_RULES.closeBorders.attack;
  return m;
}

/** Defesa do território pela carta do dono. */
export function powerDefenseMult(game: Game, target: number): number {
  const s = game.state;
  const st = s.terr[target];
  const p = st.owner;
  if (p < 0) return 1;
  let m = mod(game, p, 'defense');
  const id = powerOf(game, p);
  if (id === 'fervor') m *= 1 + (POWER_RULES.fervor.maxDefense * st.stability) / 100;
  if (id === 'autocracia') {
    if (st.capital) m *= POWER_RULES.autocracy.capitalDefense;
    if (effectOn(game, p, 'lei_marcial')) m *= POWER_RULES.martialLaw.defense;
  }
  if (id === 'liga') m *= 1 + POWER_RULES.league.perAlliance * Math.min(POWER_RULES.league.maxAlliances, activeAlliances(game, p));
  return m;
}

/** Preparação: multiplicador do atacante e segundos extras do defensor. */
export function powerPrep(game: Game, p: number, target: number, sec: Sector, prepS: number): number {
  let out = prepS * mod(game, p, 'prep');
  if (powerOf(game, p) === 'talassocracia' && sec.kind !== 'land') out *= POWER_RULES.landing.prep;
  const owner = game.state.terr[target].owner;
  if (owner >= 0 && effectOn(game, owner, 'fronteiras')) out += POWER_RULES.closeBorders.prepS;
  return out;
}

/** Saque da Horda: tesouro na hora da conquista. */
export function plunder(game: Game, p: number, t: number): number {
  if (!hasPower(game, p, 'horda')) return 0;
  const pop = game.state.terr[t].pop;
  return POWER_RULES.plunder.base + POWER_RULES.plunder.perSqrtPop * Math.sqrt(Math.max(0, pop));
}

// ------------------------------------------------------------- decretos

export interface PowerPreview {
  ok: boolean;
  reason: string;
  /** custo em tesouro (quando houver) */
  cost: number;
  /** quantidade (reserva ganha etc.) */
  amount: number;
  readyInS: number;
  text: string;
}

function annexCost(game: Game, t: number): number {
  const st = game.state.terr[t];
  return Math.round(POWER_RULES.annex.base + POWER_RULES.annex.costPerDefense * st.guard);
}

export function previewPower(game: Game, p: number, target = -1): PowerPreview {
  const s = game.state;
  const pl = s.players[p];
  const none = (reason: string, extra: Partial<PowerPreview> = {}): PowerPreview => ({ ok: false, reason, cost: 0, amount: 0, readyInS: 0, text: '', ...extra });
  if (!pl?.power) return none('Sem carta de potência.');
  const def = POWERS[pl.power.id];
  if (def.mechanic.kind !== 'active') return none(`${def.mechanic.name} age sozinha.`);
  if (pl.eliminated) return none('Facção eliminada.');
  if (s.phase !== 'running') return none('A partida ainda não começou.');
  const readyInS = Math.max(0, pl.power.readyAtS - s.timeS);
  if (readyInS > 0) return none(`Recarga: ${Math.ceil(readyInS)} s.`, { readyInS });
  const terr = s.terr;
  const validT = Number.isInteger(target) && target >= 0 && target < terr.length && game.map.territories[target].playable;
  switch (pl.power.id) {
    case 'imperio': {
      if (!validT) return none('Escolha um território neutro vizinho.');
      if (terr[target].owner >= 0) return none('Só territórios neutros podem ser anexados.');
      if (!game.map.links[target].some((l) => terr[l.to].owner === p)) return none('O território precisa fazer fronteira com você.');
      if (s.disputes.some((d) => d.target === target && (d.status === 'active' || d.status === 'preparing'))) return none('Território em disputa.');
      const cost = annexCost(game, target);
      if (cost > pl.treasury) return none(`Tesouro insuficiente: a anexação custa ${fmt(cost)}.`, { cost });
      return { ok: true, reason: '', cost, amount: 0, readyInS: 0, text: `Anexar ${territoryName(game, target)} por ${fmt(cost)} de tesouro.` };
    }
    case 'quartel': {
      const ri = reserveInfo(game, p);
      const amount = Math.floor(Math.min(ri.cap * POWER_RULES.mobilize.capShare, ri.cap * POWER_RULES.mobilize.maxFill - ri.total));
      if (amount < 1) return none('A reserva já está muito acima do limite.');
      return { ok: true, reason: '', cost: 0, amount, readyInS: 0, text: `+${fmt(amount)} de reserva; estabilidade −${POWER_RULES.mobilize.stabilityLoss} em todos os seus territórios.` };
    }
    case 'mercado': {
      if (!validT || terr[target].owner !== p) return none('Escolha um território seu.');
      if (pl.power.zones.includes(target)) return none('Este território já é uma zona especial.');
      const old = pl.power.zones.length >= POWER_RULES.zone.max ? pl.power.zones[0] : -1;
      return { ok: true, reason: '', cost: 0, amount: 0, readyInS: 0, text: `Zona especial em ${territoryName(game, target)}${old >= 0 ? `; ${territoryName(game, old)} deixa de ser zona` : ''}.` };
    }
    case 'mercantil': {
      const ri = reserveInfo(game, p);
      const room = Math.floor(ri.cap * 1.2 - ri.total);
      const afford = Math.floor(pl.treasury / POWER_RULES.mercenaries.price);
      const amount = Math.min(POWER_RULES.mercenaries.amount, room, afford);
      if (room < 1) return none('A reserva já está acima do limite.');
      if (amount < 5) return none('Tesouro insuficiente para contratar mercenários.');
      const cost = Math.ceil(amount * POWER_RULES.mercenaries.price);
      return { ok: true, reason: '', cost, amount, readyInS: 0, text: `Contratar ${fmt(amount)} de reserva por ${fmt(cost)}.` };
    }
    case 'autocracia':
      return { ok: true, reason: '', cost: 0, amount: 0, readyInS: 0, text: `Lei marcial por ${POWER_RULES.martialLaw.seconds} s.` };
    case 'hegemonia': {
      const q = s.players[target];
      if (!Number.isInteger(target) || !q || target === p) return none('Escolha uma facção rival.');
      if (q.eliminated) return none('Facção eliminada.');
      const rel = relation(s, p, target);
      if (rel === 'ally' || rel === 'leaving') return none('Não é possível sancionar um aliado.');
      return { ok: true, reason: '', cost: 0, amount: 0, readyInS: 0, text: `Sanções contra ${q.name} por ${POWER_RULES.sanctions.seconds} s.` };
    }
    case 'fortaleza':
      return { ok: true, reason: '', cost: 0, amount: 0, readyInS: 0, text: `Fronteiras fechadas por ${POWER_RULES.closeBorders.seconds} s.` };
    default:
      return none('Esta carta não tem decreto.');
  }
}

export function activatePower(game: Game, p: number, target = -1): Result {
  const pv = previewPower(game, p, target);
  if (!pv.ok) return fail(pv.reason);
  const s = game.state;
  const pl = s.players[p];
  const pw = pl.power!;
  const def = POWERS[pw.id];
  pw.readyAtS = s.timeS + (def.mechanic.cooldownS ?? 60);
  pw.uses += 1;
  const name = def.mechanic.name;
  switch (pw.id) {
    case 'imperio':
      pl.treasury -= pv.cost;
      conquer(game, target, p, null);
      s.terr[target].guard = Math.min(guardCap(game, target), localResistance(game, target) * 0.5);
      logEvent(game, 'economy', `${name}: ${pl.name} anexou ${territoryName(game, target)} por ${fmt(pv.cost)}.`, [p], target);
      break;
    case 'quartel':
      pl.reserve += pv.amount;
      for (const t of ownedBy(game, p)) s.terr[t].stability = clamp(s.terr[t].stability - POWER_RULES.mobilize.stabilityLoss, 0, 100);
      logEvent(game, 'economy', `${name}: ${pl.name} convocou ${fmt(pv.amount)} de reserva.`, [p], pl.capital);
      break;
    case 'mercado':
      pw.zones.push(target);
      while (pw.zones.length > POWER_RULES.zone.max) pw.zones.shift();
      logEvent(game, 'economy', `${name}: ${territoryName(game, target)} virou zona econômica especial de ${pl.name}.`, [p], target);
      break;
    case 'mercantil':
      pl.treasury -= pv.cost;
      pl.reserve += pv.amount;
      logEvent(game, 'economy', `${name}: ${pl.name} contratou ${fmt(pv.amount)} de reserva por ${fmt(pv.cost)}.`, [p], pl.capital);
      break;
    case 'autocracia':
      pl.effects.lei_marcial = s.timeS + POWER_RULES.martialLaw.seconds;
      for (const t of ownedBy(game, p)) s.terr[t].stability = clamp(s.terr[t].stability + POWER_RULES.martialLaw.stability, 0, 100);
      logEvent(game, 'economy', `${name}: ${pl.name} decretou lei marcial por ${POWER_RULES.martialLaw.seconds} s.`, [p], pl.capital);
      break;
    case 'hegemonia':
      s.players[target].effects.sancoes = s.timeS + POWER_RULES.sanctions.seconds;
      logEvent(game, 'diplomacy', `${name}: ${pl.name} impôs sanções a ${playerName(game, target)} por ${POWER_RULES.sanctions.seconds} s.`, [p, target]);
      break;
    case 'fortaleza':
      pl.effects.fronteiras = s.timeS + POWER_RULES.closeBorders.seconds;
      logEvent(game, 'diplomacy', `${name}: ${pl.name} fechou as fronteiras por ${POWER_RULES.closeBorders.seconds} s.`, [p], pl.capital);
      break;
  }
  return ok();
}

// ------------------------------------------------------------- passivas

/** Efeitos contínuos das cartas, depois da economia de cada tick. */
export function stepPowers(game: Game, dt: number, inDispute: Set<number>): void {
  const s = game.state;
  let any = false;
  for (const pl of s.players) if (pl.power && !pl.eliminated) { any = true; break; }
  if (!any) return;
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    const pw = pl.power;
    if (!pw || pl.eliminated) continue;
    if (pw.id === 'petroestado' && pl.treasury > 0) {
      pl.treasury += Math.min(POWER_RULES.fund.maxPerS, (pl.treasury * POWER_RULES.fund.per10s) / 10) * dt;
    }
    if (pw.id === 'mercado' && pw.zones.length) {
      pw.zones = pw.zones.filter((t) => s.terr[t].owner === p);
      for (const t of pw.zones) {
        const st = s.terr[t];
        st.infra = Math.min(100, st.infra + (POWER_RULES.zone.infraPerMin / 60) * dt);
      }
    }
  }
  for (const t of game.map.playable) {
    const st = s.terr[t];
    if (st.owner < 0) continue;
    const id = s.players[st.owner].power?.id;
    if (id === 'federacao' && !inDispute.has(t)) {
      const cap = guardCap(game, t) * POWER_RULES.militia.share;
      if (st.guard < cap) st.guard = Math.min(cap, st.guard + POWER_RULES.militia.perS * dt);
    } else if (id === 'autocracia' && st.stability < POWER_RULES.autocracy.stabilityFloor) {
      st.stability = POWER_RULES.autocracy.stabilityFloor;
    }
  }
}

/** Obra concluída (Inovação da Tecnocracia). */
export function onBuilt(game: Game, p: number): void {
  const pw = game.state.players[p]?.power;
  if (pw?.id === 'tecnocracia') pw.innovation = Math.min(POWER_RULES.innovation.maxLevels, pw.innovation + 1);
}

// ------------------------------------------------------------- bots

/** Decide se um bot usa o decreto agora. Devolve o alvo (ou -1) ou null. */
export function botPowerTarget(game: Game, p: number): number | null {
  const s = game.state;
  const pl = s.players[p];
  const pw = pl.power;
  if (!pw || POWERS[pw.id].mechanic.kind !== 'active' || s.timeS < pw.readyAtS) return null;
  const underAttack = s.disputes.some((d) => d.defender === p && (d.status === 'active' || d.status === 'preparing'));
  const ri = reserveInfo(game, p);
  const fill = ri.cap > 0 ? ri.total / ri.cap : 1;
  switch (pw.id) {
    case 'imperio': {
      let best = -1, bestCost = Infinity;
      for (const t of ownedBy(game, p)) {
        for (const l of game.map.links[t]) {
          const v = l.to;
          if (!game.map.territories[v].playable || s.terr[v].owner >= 0) continue;
          const c = annexCost(game, v);
          if (c < bestCost) { bestCost = c; best = v; }
        }
      }
      return best >= 0 && pl.treasury > bestCost * 1.6 ? best : null;
    }
    case 'quartel':
      return (underAttack || fill < 0.45) && s.timeS > 60 ? -1 : null;
    case 'mercado': {
      let best = -1, bestV = -1;
      for (const t of ownedBy(game, p)) {
        if (pw.zones.includes(t)) continue;
        const v = s.terr[t].pop * game.map.territories[t].econIndex;
        if (v > bestV) { bestV = v; best = t; }
      }
      return best;
    }
    case 'mercantil':
      return (underAttack || fill < 0.5) && pl.treasury > 260 ? -1 : null;
    case 'autocracia': {
      const own = ownedBy(game, p);
      const avg = own.reduce((a, t) => a + s.terr[t].stability, 0) / Math.max(1, own.length);
      return underAttack || avg < 40 ? -1 : null;
    }
    case 'hegemonia': {
      let best = -1, bestN = -1;
      for (let q = 0; q < s.players.length; q++) {
        if (q === p || s.players[q].eliminated) continue;
        const rel = relation(s, p, q);
        if (rel === 'ally' || rel === 'leaving') continue;
        const n = countOwned(game, q);
        if (n > bestN) { bestN = n; best = q; }
      }
      return best >= 0 && s.timeS > 45 ? best : null;
    }
    case 'fortaleza':
      return underAttack ? -1 : null;
    default:
      return null;
  }
}
