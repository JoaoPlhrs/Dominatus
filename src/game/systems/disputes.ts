// Disputas territoriais abstratas.
//
// Modelo: cada lado tem uma força efetiva (reserva × multiplicadores). Depois
// da preparação, os dois lados perdem força no mesmo ritmo; quem zerar
// primeiro perde. O resultado é, portanto, previsível pela razão entre as
// forças — o que o jogador vê na prévia — e muda apenas com reforços,
// respostas e apoio de aliados que chegam durante a disputa.
import { BUILDINGS, effectAt } from '../config/buildings';
import { RULES } from '../config/rules';
import { TERRAIN } from '../config/terrain';
import { clamp, dec, fail, fmt, logEvent, nextId, ok, playerName, relation, territoryName, type Game, type Result } from '../engine/core';
import { otherSide, sectorName, type Sector } from '../map/graph';
import type { DisputeState, TransferState } from '../state/types';
import { guardCap, level, localResistance, neutralGuard, reserveInfo } from './formulas';
import { createTransfer, mobilizationPoints, planTravel, type TravelPlan } from './mobility';
import { canSee } from './visibility';
import { powerAttackMult, powerDefenseMult, powerPrep } from './powers';

export type Risk = 'baixo' | 'medio' | 'alto';

export interface DisputePreview {
  ok: boolean;
  reason: string;
  sector: Sector | null;
  from: number;
  commit: number;
  attackMult: number;
  attack: number;
  defense: number;
  defenseMult: number;
  /** resistência estimada sem informação completa */
  estimated: boolean;
  ratio: number;
  risk: Risk;
  prepS: number;
  durationS: number;
  launchCost: number;
  reserveAfter: number;
  modifiers: Array<{ label: string; value: string; good: boolean }>;
  plan: TravelPlan | null;
}

export function riskOf(ratio: number): Risk {
  if (ratio >= RULES.dispute.riskLowRatio) return 'baixo';
  if (ratio >= RULES.dispute.riskMediumRatio) return 'medio';
  return 'alto';
}

export function launchCost(commit: number): number {
  return Math.round(RULES.dispute.launchCostBase + RULES.dispute.launchCostK * commit);
}

/** Disputas simultâneas por facção; mapas com muitos territórios pequenos permitem mais. */
export function maxActiveDisputes(game: Game): number {
  const u = game.map.unitScale;
  return RULES.dispute.maxActivePerPlayer + (u >= 4 ? 2 : u >= 2 ? 1 : 0);
}

export function activeDisputesOf(game: Game, p: number): DisputeState[] {
  return game.state.disputes.filter((d) => d.attacker === p && (d.status === 'preparing' || d.status === 'active'));
}

export function disputeOn(game: Game, t: number): DisputeState | undefined {
  return game.state.disputes.find((d) => d.target === t && (d.status === 'preparing' || d.status === 'active'));
}

/** Setores válidos para a facção atacar o alvo: lados próprios do setor. */
export function frontSectors(game: Game, p: number, target: number): Sector[] {
  const s = game.state;
  const out: Sector[] = [];
  for (const l of game.map.links[target]) {
    if (s.terr[l.to].owner !== p) continue;
    for (const sec of l.sectors) out.push(sec);
  }
  return out;
}

export function sectorUsable(game: Game, p: number, sec: Sector, target: number): string {
  const from = otherSide(sec, target);
  if (game.state.terr[from].owner !== p) return 'O outro lado deste setor não é seu.';
  if (sec.kind === 'travessia' && level(game.state.terr[from], 'naval_base') <= 0) return `Travessia exige base naval em ${territoryName(game, from)}.`;
  return '';
}

export function defenseMultiplier(game: Game, target: number, sec: Sector): number {
  const st = game.state.terr[target];
  return TERRAIN[sec.terrain].defense * (1 + effectAt(BUILDINGS.city_defense.effects.defense, level(st, 'city_defense'))) * powerDefenseMult(game, target);
}

export function attackMultiplier(game: Game, p: number, from: number, sec: Sector, readiness?: number): number {
  const st = game.state.terr[from];
  const conn = effectAt(BUILDINGS.land_base.effects.connection, level(st, 'land_base'));
  const long = sec.kind === 'land' && sec.km >= RULES.dispute.longFrontKm ? RULES.dispute.longFrontBonus : 0;
  const r = readiness ?? game.state.players[p].readiness;
  return r * (1 + conn + long) * powerAttackMult(game, p, otherSide(sec, from), sec);
}

/** Resistência bruta (sem multiplicadores) de um território agora. */
export function rawDefense(game: Game, t: number): { local: number; guard: number } {
  const st = game.state.terr[t];
  if (st.owner < 0) return { local: 0, guard: st.guard };
  return { local: localResistance(game, t), guard: st.guard };
}

export function previewDispute(game: Game, p: number, target: number, sectorId: string, commit: number): DisputePreview {
  const s = game.state;
  const pl = s.players[p];
  const sec = game.map.sectorById.get(sectorId) ?? null;
  const blank: DisputePreview = {
    ok: false, reason: '', sector: sec, from: -1, commit, attackMult: 0, attack: 0, defense: 0, defenseMult: 1, estimated: false,
    ratio: 0, risk: 'alto', prepS: 0, durationS: 0, launchCost: launchCost(commit), reserveAfter: pl.reserve - commit, modifiers: [], plan: null,
  };
  const info = game.map.territories[target];
  if (!info?.playable) return { ...blank, reason: 'Território inválido.' };
  const st = s.terr[target];
  if (st.owner === p) return { ...blank, reason: 'O território já é seu.' };
  if (pl.eliminated) return { ...blank, reason: 'Facção eliminada.' };
  const rel = relation(s, p, st.owner);
  if (st.owner >= 0 && rel !== 'neutral') {
    const why = rel === 'ally' ? 'É um aliado.' : rel === 'leaving' ? 'A janela de saída da aliança ainda está aberta.' : rel === 'nap' ? 'Há um tratado de não agressão em vigor.' : 'Há uma trégua em vigor.';
    return { ...blank, reason: why };
  }
  if (!sec || (sec.a !== target && sec.b !== target)) return { ...blank, reason: 'Escolha um setor da fronteira com este território.' };
  const bad = sectorUsable(game, p, sec, target);
  if (bad) return { ...blank, reason: bad };
  const from = otherSide(sec, target);
  if (disputeOn(game, target)) return { ...blank, from, reason: 'Este território já está em disputa.' };
  if (activeDisputesOf(game, p).length >= maxActiveDisputes(game)) return { ...blank, from, reason: `Limite de ${maxActiveDisputes(game)} disputas simultâneas.` };
  const cd = pl.failCooldown[target] ?? 0;
  if (s.timeS < cd) return { ...blank, from, reason: `Recarga: aguarde ${Math.ceil(cd - s.timeS)} s para tentar de novo.` };

  // deslocamento da reserva até o setor
  const plan = planTravel(game, p, mobilizationPoints(game, p), from, { allowAir: true });
  const fi = game.map.territories[from];
  const cross = (Math.hypot(sec.mx - fi.lx, sec.my - fi.ly) / game.map.landUnitsPerS) * TERRAIN[sec.terrain].travel;
  const prepS = plan ? Math.max(RULES.mobility.minPrepS, powerPrep(game, p, target, sec, plan.seconds + cross)) : 0;

  const attackMult = attackMultiplier(game, p, from, sec);
  const defenseMult = defenseMultiplier(game, target, sec);
  const visible = canSee(game, p, target);
  let raw = rawDefense(game, target);
  if (!visible && st.owner >= 0) {
    // sem visão: estima pela metade do limite de reserva local
    raw = { local: localResistance(game, target), guard: guardCap(game, target) * 0.5 };
  }
  const defense = (raw.local + raw.guard) * defenseMult;
  const attack = commit * attackMult;
  const ratio = defense > 0 ? attack / defense : 99;
  const pace = TERRAIN[sec.terrain].pace;
  const rate = Math.max(1e-6, ((attack + defense) / 2 / RULES.dispute.baseDurationS) * pace);
  const durationS = Math.max(RULES.dispute.minDurationS, Math.min(attack, defense) / rate);

  const modifiers: DisputePreview['modifiers'] = [];
  const terr = TERRAIN[sec.terrain];
  if (terr.defense !== 1) modifiers.push({ label: terr.defense > 1.15 ? `Terreno difícil (${terr.label})` : terr.label, value: `resistência ×${dec(terr.defense)}`, good: false });
  const cdl = level(st, 'city_defense');
  if (cdl > 0) modifiers.push({ label: 'Proteção elevada', value: `defesa urbana +${Math.round(effectAt(BUILDINGS.city_defense.effects.defense, cdl) * 100)}%`, good: false });
  const conn = effectAt(BUILDINGS.land_base.effects.connection, level(s.terr[from], 'land_base'));
  if (conn > 0) modifiers.push({ label: 'Conexão reforçada', value: `+${Math.round(conn * 100)}% de força`, good: true });
  if (sec.kind === 'land' && sec.km >= RULES.dispute.longFrontKm) modifiers.push({ label: 'Fronteira extensa', value: `+${Math.round(RULES.dispute.longFrontBonus * 100)}% de força`, good: true });
  if (pl.readiness < 0.999) modifiers.push({ label: 'Prontidão', value: `×${dec(pl.readiness)}`, good: false });
  if (st.owner >= 0 && st.stability < 50) modifiers.push({ label: 'Estabilidade baixa no alvo', value: `${Math.round(st.stability)}`, good: true });

  const res: DisputePreview = {
    ok: true, reason: '', sector: sec, from, commit, attackMult, attack, defense, defenseMult, estimated: !visible && st.owner >= 0,
    ratio, risk: riskOf(ratio), prepS, durationS, launchCost: launchCost(commit), reserveAfter: pl.reserve - commit, modifiers, plan,
  };
  if (!plan) return { ...res, ok: false, reason: 'Sem caminho até este setor a partir dos seus pontos de mobilização.' };
  if (!(commit >= RULES.dispute.minCommit)) return { ...res, ok: false, reason: `Comprometa pelo menos ${RULES.dispute.minCommit} de reserva.` };
  if (commit > pl.reserve + 1e-6) return { ...res, ok: false, reason: 'Reserva livre insuficiente.' };
  if (res.launchCost > pl.treasury) return { ...res, ok: false, reason: `Tesouro insuficiente: a disputa custa ${fmt(res.launchCost)}.` };
  return res;
}

export function startDispute(game: Game, p: number, target: number, sectorId: string, commit: number): Result {
  const pv = previewDispute(game, p, target, sectorId, commit);
  if (!pv.ok || !pv.sector || !pv.plan) return fail(pv.reason);
  const s = game.state;
  const pl = s.players[p];
  const sec = pv.sector;
  const st = s.terr[target];
  const cap = reserveInfo(game, p).cap;
  pl.reserve -= commit;
  pl.treasury -= pv.launchCost;
  const id = nextId(s, 'd');
  const d: DisputeState = {
    id,
    attacker: p,
    defender: st.owner,
    target,
    sectorId: sec.id,
    from: pv.from,
    origin: pv.plan.via[0],
    status: 'preparing',
    committed: commit,
    attack: 0,
    defense: 0,
    attack0: 0,
    defense0: 0,
    attackMult: pv.attackMult,
    defenseMult: pv.defenseMult,
    attackIn: 0,
    defenseIn: 0,
    rate: 0,
    prepEndS: s.timeS + pv.prepS,
    startS: s.timeS,
    endS: 0,
    pending: [],
    supporters: [],
    defenseParts: { local: 0, guard: 0, response: 0 },
    explain: [],
    defenderNotified: false,
    invested: 0,
  };
  pl.readiness = Math.max(RULES.reserve.readinessMin, pl.readiness - RULES.reserve.readinessDrop * (commit / Math.max(1, cap)));
  s.disputes.push(d);
  // a reserva viaja até o setor: o marcador termina no meio do setor
  const path = [...pv.plan.path, sec.mx, sec.my];
  createTransfer(game, p, 'mobilize', commit, { ...pv.plan, path, seconds: pv.prepS }, { disputeId: id, side: 'attack', to: target });
  const sname = sectorName(game.map, sec, target);
  logEvent(
    game,
    'dispute_start',
    `${pl.name} prepara disputa por ${territoryName(game, target)} (${sname}) com ${fmt(commit)} de reserva.`,
    st.owner >= 0 ? [p, st.owner] : [p],
    target,
  );
  // resposta automática do defensor humano
  if (st.owner >= 0) {
    const def = s.players[st.owner];
    if (def.autoDefense > 0 && !def.isBot) {
      const need = Math.max(0, pv.attack - pv.defense) / Math.max(0.01, pv.defenseMult) * RULES.dispute.autoDefenseCover + 5;
      const amount = Math.min(def.reserve * def.autoDefense, need);
      if (amount >= 1) respond(game, st.owner, id, Math.floor(amount), true);
    }
  }
  return ok(id);
}

/** Envia reserva para uma disputa: defensor, atacante (reforço) ou aliado (apoio). */
export function previewRespond(game: Game, p: number, disputeId: string, amount: number): { ok: boolean; reason: string; side: 'attack' | 'defense' | ''; seconds: number; max: number; plan: TravelPlan | null } {
  const s = game.state;
  const d = s.disputes.find((x) => x.id === disputeId);
  const none = (reason: string) => ({ ok: false, reason, side: '' as const, seconds: 0, max: 0, plan: null });
  if (!d || (d.status !== 'active' && d.status !== 'preparing')) return none('A disputa já terminou.');
  const pl = s.players[p];
  let side: 'attack' | 'defense';
  let dest: number;
  let maxShare = 1;
  if (p === d.defender) { side = 'defense'; dest = d.target; }
  else if (p === d.attacker) { side = 'attack'; dest = d.from; }
  else if (d.defender >= 0 && relation(s, p, d.defender) === 'ally') { side = 'defense'; dest = d.target; maxShare = RULES.diplomacy.supportMaxShare; }
  else if (relation(s, p, d.attacker) === 'ally') { side = 'attack'; dest = d.from; maxShare = RULES.diplomacy.supportMaxShare; }
  else return none('Você não participa desta disputa.');
  const max = Math.floor(pl.reserve * maxShare);
  const plan = planTravel(game, p, mobilizationPoints(game, p), dest, { allowAir: true, extraPassable: [dest] });
  if (!plan) return { ok: false, reason: 'Sem caminho até a disputa.', side, seconds: 0, max, plan: null };
  if (!(amount >= 1)) return { ok: false, reason: 'Escolha uma quantidade.', side, seconds: plan.seconds, max, plan };
  if (amount > max) return { ok: false, reason: `Máximo agora: ${fmt(max)}.`, side, seconds: plan.seconds, max, plan };
  return { ok: true, reason: '', side, seconds: plan.seconds, max, plan };
}

export function respond(game: Game, p: number, disputeId: string, amount: number, auto = false): Result {
  const pv = previewRespond(game, p, disputeId, amount);
  if (!pv.ok || !pv.plan) return fail(pv.reason);
  const s = game.state;
  const d = s.disputes.find((x) => x.id === disputeId)!;
  const pl = s.players[p];
  pl.reserve -= amount;
  const sec = game.map.sectorById.get(d.sectorId)!;
  const path = [...pv.plan.path, sec.mx, sec.my];
  const kind = p === d.attacker || p === d.defender ? 'mobilize' : 'support';
  const tr = createTransfer(game, p, kind, amount, { ...pv.plan, path }, { disputeId, side: pv.side, to: d.target });
  d.pending.push({ side: pv.side as 'attack' | 'defense', player: p, amount, arriveS: tr.arriveS, transferId: tr.id });
  if (p !== d.attacker && p !== d.defender && !d.supporters.includes(p)) d.supporters.push(p);
  const who = playerName(game, p);
  const what = p === d.defender ? (auto ? 'Resposta automática' : 'Resposta') : p === d.attacker ? 'Reforço' : 'Apoio aliado';
  logEvent(game, 'defense', `${what}: ${who} enviou ${fmt(amount)} para ${territoryName(game, d.target)}.`, [p, d.attacker, d.defender].filter((x) => x >= 0), d.target);
  return ok(tr.id);
}

function activate(game: Game, d: DisputeState): void {
  const s = game.state;
  const sec = game.map.sectorById.get(d.sectorId)!;
  const raw = rawDefense(game, d.target);
  d.defenseParts = { local: raw.local, guard: raw.guard, response: d.defenseIn };
  // a defesa vale como está agora (lei marcial, estabilidade, alianças)
  d.defenseMult = defenseMultiplier(game, d.target, sec);
  // a reserva local passa a fazer parte da disputa
  s.terr[d.target].guard = 0;
  d.attack0 = d.attackIn * d.attackMult;
  d.attack = d.attack0;
  d.defense0 = (raw.local + raw.guard + d.defenseIn) * d.defenseMult;
  d.defense = d.defense0;
  const pace = TERRAIN[sec.terrain].pace;
  let rate = ((d.attack0 + d.defense0) / 2 / RULES.dispute.baseDurationS) * pace;
  const minSide = Math.min(d.attack0, d.defense0);
  if (minSide > 0 && minSide / rate < RULES.dispute.minDurationS) rate = minSide / RULES.dispute.minDurationS;
  d.rate = Math.max(0.01, rate);
  d.status = 'active';
  d.startS = s.timeS;
  d.explain = [
    `Força: ${fmt(d.attackIn)} de reserva × ${dec(d.attackMult)} = ${fmt(d.attack0)}.`,
    `Resistência: (própria ${fmt(raw.local)} + reserva local ${fmt(raw.guard)} + respostas ${fmt(d.defenseIn)}) × ${dec(d.defenseMult)} = ${fmt(d.defense0)}.`,
  ];
}

/** Chegada de reserva a uma disputa (mobilização, reforço, resposta, apoio). */
export function applyDisputeArrival(game: Game, tr: TransferState): boolean {
  if (!tr.disputeId) return false;
  const s = game.state;
  const d = s.disputes.find((x) => x.id === tr.disputeId);
  const pl = s.players[tr.owner];
  d?.pending.splice(d.pending.findIndex((a) => a.transferId === tr.id) >>> 0, 1);
  if (tr.status === 'blocked') {
    if (d && tr.kind === 'mobilize' && tr.side === 'attack' && d.status === 'preparing' && tr.owner === d.attacker && d.attackIn === 0 && d.pending.every((a) => a.side !== 'attack')) {
      d.status = 'cancelled';
      d.endS = s.timeS;
      logEvent(game, 'dispute_cancel', `A disputa por ${territoryName(game, d.target)} foi cancelada: o caminho foi cortado.`, [d.attacker], d.target);
    }
    return true;
  }
  if (!d || (d.status !== 'active' && d.status !== 'preparing')) {
    // disputa encerrada: defensor guarda a reserva no território; o resto volta
    const st = s.terr[tr.to];
    if (tr.side === 'defense' && st.owner === tr.owner) {
      const room = Math.max(0, guardCap(game, tr.to) - st.guard);
      const put = Math.min(room, tr.amount);
      st.guard += put;
      pl.reserve += tr.amount - put;
    } else {
      pl.reserve += tr.amount;
    }
    return true;
  }
  if (tr.side === 'attack') {
    d.attackIn += tr.amount;
    if (d.status === 'active') d.attack += tr.amount * d.attackMult;
  } else {
    d.defenseIn += tr.amount;
    if (d.status === 'active') d.defense += tr.amount * d.defenseMult;
  }
  return true;
}

export function cancelDispute(game: Game, p: number, disputeId: string): Result {
  const s = game.state;
  const d = s.disputes.find((x) => x.id === disputeId);
  if (!d || (d.status !== 'active' && d.status !== 'preparing')) return fail('A disputa já terminou.');
  if (d.attacker !== p) return fail('Só quem iniciou pode recuar.');
  const pl = s.players[p];
  let back: number;
  if (d.status === 'preparing') {
    back = d.attackIn * RULES.dispute.prepCancelReturn;
    for (const tr of s.transfers) {
      if (tr.disputeId === d.id && tr.status === 'moving' && tr.owner === p) {
        tr.status = 'blocked';
        back += tr.amount * RULES.dispute.prepCancelReturn;
      }
    }
  } else {
    back = (d.attack / d.attackMult) * RULES.dispute.retreatReturn;
    for (const tr of s.transfers) {
      if (tr.disputeId === d.id && tr.status === 'moving' && tr.owner === p) { tr.status = 'blocked'; back += tr.amount; }
    }
    restoreDefense(game, d);
  }
  pl.reserve += back;
  d.status = 'cancelled';
  d.endS = s.timeS;
  logEvent(game, 'dispute_cancel', `${pl.name} recuou da disputa por ${territoryName(game, d.target)}; ${fmt(back)} de reserva voltaram.`, [p, d.defender].filter((x) => x >= 0), d.target);
  return ok();
}

/** Devolve ao território a resistência restante do defensor. */
function restoreDefense(game: Game, d: DisputeState): void {
  const s = game.state;
  const st = s.terr[d.target];
  const remRaw = Math.max(0, d.defense / d.defenseMult);
  if (st.owner < 0) {
    st.guard = Math.min(neutralGuard(game.map.territories[d.target].popM), remRaw);
    return;
  }
  const local = d.defenseParts.local;
  const keep = Math.max(0, remRaw - local);
  const cap = guardCap(game, d.target);
  st.guard = Math.min(cap, keep);
  const extra = keep - st.guard;
  if (extra > 0 && d.defender >= 0) s.players[d.defender].reserve += extra;
}

/** Ritmo das disputas, a cada tick. */
export function stepDisputes(game: Game, dt: number, conquer: (t: number, newOwner: number, d: DisputeState) => void): void {
  const s = game.state;
  for (const d of s.disputes) {
    if (d.status === 'preparing') {
      // a frente ainda existe?
      if (!ensureFront(game, d)) continue;
      if (d.attackIn > 0 && s.timeS >= d.prepEndS) activate(game, d);
      if (!d.defenderNotified && d.defender >= 0) {
        d.defenderNotified = true;
      }
      continue;
    }
    if (d.status !== 'active') continue;
    if (!ensureFront(game, d)) continue;
    d.attack -= d.rate * dt;
    d.defense -= d.rate * dt;
    if (d.defense <= 0 && d.attack > 0) {
      d.status = 'attacker_won';
      d.endS = s.timeS;
      conquer(d.target, d.attacker, d);
    } else if (d.attack <= 0) {
      d.status = 'defender_won';
      d.endS = s.timeS;
      d.attack = 0;
      restoreDefense(game, d);
      s.players[d.attacker].failCooldown[d.target] = s.timeS + RULES.dispute.failCooldownS;
      logEvent(
        game,
        'dispute_lost',
        `${territoryName(game, d.target)} resistiu a ${playerName(game, d.attacker)}. ${d.explain[0] ?? ''} ${d.explain[1] ?? ''}`.trim(),
        [d.attacker, d.defender].filter((x) => x >= 0),
        d.target,
      );
    }
  }
  // limpeza das encerradas há mais de 8 s
  if (s.disputes.length > 30) s.disputes = s.disputes.filter((d) => d.status === 'active' || d.status === 'preparing' || s.timeS - d.endS < 8);
}

function ensureFront(game: Game, d: DisputeState): boolean {
  const s = game.state;
  if (s.terr[d.from].owner === d.attacker) return true;
  // procura outro território próprio que toque o alvo
  const alt = game.map.links[d.target].find((l) => s.terr[l.to].owner === d.attacker && !l.sea);
  if (alt) { d.from = alt.to; return true; }
  const back = d.status === 'active' ? (d.attack / d.attackMult) * 0.5 : d.attackIn * 0.5;
  s.players[d.attacker].reserve += back;
  if (d.status === 'active') restoreDefense(game, d);
  d.status = 'cancelled';
  d.endS = s.timeS;
  logEvent(game, 'dispute_cancel', `${playerName(game, d.attacker)} perdeu a frente com ${territoryName(game, d.target)}; a disputa foi encerrada.`, [d.attacker, d.defender].filter((x) => x >= 0), d.target);
  return false;
}

export function truceDispute(game: Game, d: DisputeState): void {
  const s = game.state;
  const back = d.status === 'active' ? (d.attack / d.attackMult) * RULES.diplomacy.truceReturn : d.attackIn * RULES.diplomacy.truceReturn;
  s.players[d.attacker].reserve += back;
  for (const tr of s.transfers) if (tr.disputeId === d.id && tr.status === 'moving' && tr.owner === d.attacker) { tr.status = 'blocked'; s.players[d.attacker].reserve += tr.amount; }
  if (d.status === 'active') restoreDefense(game, d);
  d.status = 'truce';
  d.endS = s.timeS;
}

/** Restante bruto do atacante depois da vitória. */
export function attackerRemainder(d: DisputeState): number {
  return clamp(d.attack / d.attackMult, 0, Infinity);
}

export interface InvestPreview { ok: boolean; reason: string; stabilityGain: number; defenseGain: number; max: number }

/** Investir tesouro em estabilidade; durante uma disputa, também reforça a resistência. */
export function previewInvest(game: Game, p: number, t: number, amount: number): InvestPreview {
  const s = game.state;
  const st = s.terr[t];
  const none = (reason: string, max = 0): InvestPreview => ({ ok: false, reason, stabilityGain: 0, defenseGain: 0, max });
  if (!st || st.owner !== p) return none('Só em territórios próprios.');
  const pl = s.players[p];
  const max = Math.max(0, Math.floor(pl.treasury));
  const d = disputeOn(game, t);
  const defending = d && d.defender === p;
  const capLeft = defending ? Math.max(0, guardCap(game, t) * RULES.dispute.stabilityInvestCap - d.invested) : 0;
  const stabilityGain = Math.min(100 - st.stability, amount / RULES.mobility.fundsPerStability);
  const defenseGain = defending ? Math.min(capLeft, amount * RULES.dispute.stabilityInvestK) : 0;
  if (stabilityGain <= 0.01 && defenseGain <= 0.01) return none(defending ? 'O reforço por investimento já chegou ao teto nesta disputa e a estabilidade está no máximo.' : 'A estabilidade já está no máximo.', max);
  if (!(amount >= 1)) return { ok: false, reason: 'Escolha um valor.', stabilityGain, defenseGain, max };
  if (amount > max) return { ok: false, reason: 'Tesouro insuficiente.', stabilityGain, defenseGain, max };
  return { ok: true, reason: '', stabilityGain, defenseGain, max };
}

export function investStability(game: Game, p: number, t: number, amount: number): Result {
  const pv = previewInvest(game, p, t, amount);
  if (!pv.ok) return fail(pv.reason);
  const s = game.state;
  const st = s.terr[t];
  s.players[p].treasury -= amount;
  st.stability = clamp(st.stability + pv.stabilityGain, 0, 100);
  const d = disputeOn(game, t);
  if (d && d.defender === p && pv.defenseGain > 0) {
    d.invested += pv.defenseGain;
    d.defenseIn += pv.defenseGain;
    if (d.status === 'active') d.defense += pv.defenseGain * d.defenseMult;
  }
  logEvent(game, 'economy', `${playerName(game, p)} investiu ${fmt(amount)} em estabilidade em ${territoryName(game, t)}${pv.defenseGain > 0 ? ` (+${fmt(pv.defenseGain)} de resistência)` : ''}.`, [p], t);
  return ok();
}
