// Bots: decidem com a mesma informação e os mesmos comandos de um jogador
// humano (visibilidade limitada, sem recursos extras). O perfil muda as
// prioridades; a dificuldade muda ritmo, alcance do planejamento e risco.
// Cada ação tomada fica registrada em `state.botLog` com o motivo.
import { BOT_PROFILES, DIFFICULTY, type BotProfile, type DifficultyRule } from '../config/bots';
import { BUILDINGS, type BuildingType } from '../config/buildings';
import { RULES } from '../config/rules';
import { applyCommand, type Command } from '../engine/commands';
import { alliesOf, countOwned, dec, fmt, ownedBy, rand, relation, territoryName, type Game } from '../engine/core';
import { otherSide, type Sector } from '../map/graph';
import { previewBuild } from '../systems/construction';
import { maxAllies } from '../systems/diplomacy';
import {
  activeDisputesOf, attackMultiplier, maxActiveDisputes, defenseMultiplier, disputeOn, frontSectors, previewDispute, sectorUsable,
} from '../systems/disputes';
import { guardCap, level, localResistance, reserveInfo } from '../systems/formulas';
import { buyReserveCost } from '../systems/economy';
import { previewTransfer } from '../systems/mobility';
import { isEntrepot, previewTrade, routesOf, tradeSlots } from '../systems/trade';
import { canSee } from '../systems/visibility';
import { POWERS } from '../config/powers';
import { botPowerTarget } from '../systems/powers';

interface Option {
  score: number;
  kind: string;
  cmd: Command;
  why: string;
}

export function stepBots(game: Game): void {
  const s = game.state;
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    if (!pl.isBot || pl.eliminated || s.timeS < pl.botNextS) continue;
    const diff = DIFFICULTY[pl.difficulty ?? 'normal'];
    pl.botNextS = s.timeS + diff.thinkS * (0.75 + rand(s) * 0.5);
    think(game, p);
    if (s.phase !== 'running') return;
  }
}

function log(game: Game, p: number, text: string): void {
  const s = game.state;
  s.botLog.push({ tS: s.timeS, player: p, text });
  if (s.botLog.length > 300) s.botLog.splice(0, s.botLog.length - 300);
}

function run(game: Game, p: number, o: Option): boolean {
  const r = applyCommand(game, p, o.cmd);
  if (r.ok) log(game, p, o.why);
  return r.ok;
}

function tryDecree(game: Game, p: number): void {
  const target = botPowerTarget(game, p);
  if (target === null) return;
  const pw = game.state.players[p].power!;
  const name = POWERS[pw.id].mechanic.name;
  run(game, p, { score: 1, kind: 'power', cmd: { type: 'power', target }, why: `${name}${target >= 0 && POWERS[pw.id].mechanic.target !== 'rival' ? ` em ${territoryName(game, target)}` : ''}: decreto pronto e útil agora.` });
}

function think(game: Game, p: number): void {
  const pl = game.state.players[p];
  const prof = BOT_PROFILES[pl.profile ?? 'competitivo'];
  const diff = DIFFICULTY[pl.difficulty ?? 'normal'];
  answerProposals(game, p, prof);
  manageDisputes(game, p, prof, diff);
  tryDecree(game, p);
  let budget = diff.actions;
  const tried = new Set<string>();
  while (budget > 0) {
    const opts: Option[] = [];
    for (const f of [expandOption, buildOption, tradeOption, reinforceOption, diplomacyOption, stabilizeOption, mobilizeOption]) {
      const o = f(game, p, prof, diff);
      if (o && !tried.has(o.kind)) opts.push(o);
    }
    if (!opts.length) break;
    // um pouco de ruído para não serem totalmente previsíveis
    for (const o of opts) o.score *= 0.9 + rand(game.state) * 0.2;
    opts.sort((a, b) => b.score - a.score);
    const o = opts[0];
    if (o.score < 0.15) break;
    tried.add(o.kind);
    if (run(game, p, o)) budget--;
  }
}

// ------------------------------------------------------------ propostas

function answerProposals(game: Game, p: number, prof: BotProfile): void {
  const s = game.state;
  const me = s.players[p];
  const mine = countOwned(game, p);
  for (const pr of s.proposals.filter((x) => x.to === p)) {
    const from = s.players[pr.from];
    const theirs = countOwned(game, pr.from);
    const theirShare = theirs / game.map.playable.length;
    let accept = false;
    let why = '';
    switch (pr.kind) {
      case 'alliance': {
        const attackingMe = s.disputes.some((d) => d.attacker === pr.from && d.defender === p && (d.status === 'active' || d.status === 'preparing'));
        const underThreat = s.disputes.some((d) => d.defender === p && d.attacker !== pr.from && (d.status === 'active' || d.status === 'preparing'));
        let v = 0.1 + 0.6 * prof.diplomacy + from.reputation / 100 + (underThreat ? 0.15 : 0) - (attackingMe ? 0.5 : 0);
        if (theirShare >= s.settings.dominationShare * 0.5) v -= 0.6;
        accept = v >= 0.5;
        why = accept ? `aceitou aliança com ${from.name} (perfil cooperativo)` : `recusou aliança com ${from.name}${theirShare >= s.settings.dominationShare * 0.5 ? ' (facção forte demais)' : ''}`;
        break;
      }
      case 'nap':
        accept = prof.diplomacy >= 0.5 || theirs > mine * 1.2 || (prof.id !== 'competitivo' && theirs > mine * 0.8);
        why = `${accept ? 'aceitou' : 'recusou'} não agressão com ${from.name}`;
        break;
      case 'truce': {
        const d = s.disputes.find((x) => x.id === pr.disputeId);
        if (d && d.attacker === p) {
          const att = d.status === 'active' ? d.attack : d.committed * d.attackMult;
          const def = d.status === 'active' ? d.defense : d.defenseParts.local * d.defenseMult;
          accept = att < def * 1.1 || prof.diplomacy >= 0.9;
        } else accept = true;
        why = `${accept ? 'aceitou' : 'recusou'} trégua com ${from.name}`;
        break;
      }
      case 'funds_request':
        accept = prof.diplomacy >= 0.4 && me.treasury > pr.amount * 2.5 + 200;
        why = `${accept ? 'atendeu' : 'negou'} pedido de ${fmt(pr.amount)} de tesouro de ${from.name}`;
        break;
      case 'support_request':
        accept = (prof.diplomacy >= 0.4 || prof.defend >= 0.6) && me.reserve > 50;
        why = `${accept ? 'enviou' : 'negou'} apoio a ${from.name}`;
        break;
    }
    const r = applyCommand(game, p, { type: 'answer', proposalId: pr.id, accept });
    if (r.ok) log(game, p, why);
  }
}

// ------------------------------------------------------------ disputas em curso

function pendingRaw(d: { pending: Array<{ side: string; amount: number }> }, side: 'attack' | 'defense'): number {
  return d.pending.filter((a) => a.side === side).reduce((x, a) => x + a.amount, 0);
}

function manageDisputes(game: Game, p: number, prof: BotProfile, diff: DifficultyRule): void {
  const s = game.state;
  const pl = s.players[p];
  for (const d of s.disputes) {
    if (d.status !== 'active' && d.status !== 'preparing') continue;
    if (d.defender === p) {
      if (s.timeS - d.startS < diff.reactionS) continue;
      const key = `def:${d.id}`;
      const att = (d.status === 'active' ? d.attack : d.committed * d.attackMult) + pendingRaw(d, 'attack') * d.attackMult;
      const def = d.status === 'active'
        ? d.defense + pendingRaw(d, 'defense') * d.defenseMult
        : (localResistance(game, d.target) + s.terr[d.target].guard + d.defenseIn + pendingRaw(d, 'defense')) * d.defenseMult;
      const need = (att * 1.15 - def) / d.defenseMult;
      if (need <= 0) continue;
      if ((pl.botMemory[key] ?? 0) > s.timeS) continue;
      pl.botMemory[key] = s.timeS + 6;
      if (rand(s) > diff.defendChance) continue;
      const amount = Math.floor(Math.min(pl.reserve * (0.4 + 0.5 * prof.defend), need + 5));
      if (amount >= 3) {
        const r = applyCommand(game, p, { type: 'respond', disputeId: d.id, amount });
        if (r.ok) log(game, p, `defendeu ${territoryName(game, d.target)} com ${fmt(amount)} (faltavam ~${fmt(need)})`);
      }
      const left = need - Math.max(0, amount);
      if (left > 8 && pl.treasury > 250) {
        const spend = Math.floor(Math.min(pl.treasury * 0.25, left / RULES.dispute.stabilityInvestK));
        if (spend >= 20) {
          const r = applyCommand(game, p, { type: 'invest_stability', territory: d.target, amount: spend });
          if (r.ok) log(game, p, `investiu ${fmt(spend)} em estabilidade para segurar ${territoryName(game, d.target)}`);
        }
      }
      if (left > 15 && prof.diplomacy >= 0.5) {
        const ally = alliesOf(s, p).find((a) => a !== d.attacker && s.players[a].reserve > 40);
        if (ally !== undefined) {
          const r = applyCommand(game, p, { type: 'propose', to: ally, kind: 'support_request', amount: Math.ceil(left), disputeId: d.id });
          if (r.ok) log(game, p, `pediu apoio a ${s.players[ally].name} em ${territoryName(game, d.target)}`);
        } else if (d.attacker >= 0 && left > pl.reserve) {
          const r = applyCommand(game, p, { type: 'propose', to: d.attacker, kind: 'truce', disputeId: d.id });
          if (r.ok) log(game, p, `propôs trégua a ${s.players[d.attacker].name}`);
        }
      }
    } else if (d.attacker === p && d.status === 'active') {
      const att = d.attack + pendingRaw(d, 'attack') * d.attackMult;
      const def = d.defense + pendingRaw(d, 'defense') * d.defenseMult;
      if (att >= def * 1.05) continue;
      const key = `att:${d.id}`;
      if ((pl.botMemory[key] ?? 0) > s.timeS) continue;
      pl.botMemory[key] = s.timeS + 4;
      const need = (def * 1.15 - att) / d.attackMult;
      const amount = Math.floor(Math.min(pl.reserve * prof.commitShare, need + 4));
      if (amount >= 4 && amount >= need * 0.7) {
        const r = applyCommand(game, p, { type: 'respond', disputeId: d.id, amount });
        if (r.ok) log(game, p, `reforçou a disputa por ${territoryName(game, d.target)} com ${fmt(amount)}`);
      } else if (att < def * 0.7) {
        const r = applyCommand(game, p, { type: 'retreat', disputeId: d.id });
        if (r.ok) log(game, p, `recuou de ${territoryName(game, d.target)} (resistência maior que o esperado)`);
      }
    }
  }
}

// ------------------------------------------------------------ expansão

function expandOption(game: Game, p: number, prof: BotProfile, diff: DifficultyRule): Option | null {
  const s = game.state;
  const pl = s.players[p];
  if (activeDisputesOf(game, p).length >= maxActiveDisputes(game)) return null;
  const avail = pl.reserve * prof.commitShare;
  if (avail < RULES.dispute.minCommit) return null;
  const own = ownedBy(game, p);
  // sem neutros por perto, a facção aceita disputas mais apertadas contra rivais
  const neutralsNear = own.some((t) => game.map.links[t].some((l) => s.terr[l.to].owner < 0));
  const R = neutralsNear ? prof.minRatio + diff.riskOffset : Math.max(1.08, prof.minRatio + diff.riskOffset - 0.1 - 0.2 * prof.aggression);
  const seen = new Set<number>();
  type Cand = { t: number; sec: Sector; need: number; value: number; score: number };
  const cands: Cand[] = [];
  for (const t of own) {
    for (const l of game.map.links[t]) {
      const v = l.to;
      if (seen.has(v)) continue;
      seen.add(v);
      const st = s.terr[v];
      const o = st.owner;
      if (o === p) continue;
      if (o >= 0 && relation(s, p, o) !== 'neutral') continue;
      if (disputeOn(game, v)) continue;
      if ((pl.failCooldown[v] ?? 0) > s.timeS) continue;
      let best: Sector | null = null;
      let bestK = Infinity;
      for (const sec of frontSectors(game, p, v)) {
        if (sectorUsable(game, p, sec, v)) continue;
        const k = defenseMultiplier(game, v, sec) / Math.max(0.1, attackMultiplier(game, p, otherSide(sec, v), sec));
        if (k < bestK) { bestK = k; best = sec; }
      }
      if (!best) continue;
      const raw = o < 0 ? st.guard : localResistance(game, v) + (canSee(game, p, v) ? st.guard : guardCap(game, v) * 0.5);
      const margin = o >= 0 ? 1.15 : 1;
      const need = Math.max(RULES.dispute.minCommit, raw * bestK * R * margin);
      if (need > avail) continue;
      const info = game.map.territories[v];
      let value = (RULES.economy.baseIncome / game.map.unitScale + RULES.economy.popIncomeK * Math.pow(st.pop, 0.6)) * info.econIndex;
      const ownN = game.map.links[v].filter((x) => s.terr[x.to].owner === p).length;
      value *= 1 + 0.15 * Math.min(4, ownN);
      if (o >= 0) value *= (0.5 + prof.aggression) * (st.capital ? 1.4 : 1);
      cands.push({ t: v, sec: best, need, value, score: value / Math.max(5, need) });
    }
  }
  if (!cands.length) return null;
  // planejamento limitado: os fáceis olham poucos alvos (e ao acaso)
  let pool = cands;
  if (cands.length > diff.lookahead) {
    pool = [];
    const copy = [...cands];
    for (let i = 0; i < diff.lookahead && copy.length; i++) pool.push(copy.splice(Math.floor(rand(s) * copy.length), 1)[0]);
  }
  pool.sort((a, b) => b.score - a.score);
  for (const c of pool.slice(0, 3)) {
    const commit = Math.floor(Math.min(avail, Math.max(c.need * 1.1, c.need + 4)));
    const pv = previewDispute(game, p, c.t, c.sec.id, commit);
    if (!pv.ok || pv.ratio < R * 0.95) continue;
    const fill = pl.reserve / Math.max(1, reserveInfo(game, p).cap);
    const owner = s.terr[c.t].owner;
    return {
      kind: 'expand',
      score: prof.expand * (0.7 + 0.6 * fill) * (0.8 + Math.min(0.6, c.score * 4)),
      cmd: { type: 'dispute', target: c.t, sectorId: c.sec.id, commit },
      why: `disputou ${territoryName(game, c.t)}${owner >= 0 ? ` (de ${s.players[owner].name})` : ''} com ${fmt(commit)}: razão ${dec(pv.ratio)}, risco ${pv.risk}`,
    };
  }
  return null;
}

// ------------------------------------------------------------ construção

function neighborsInfo(game: Game, p: number, t: number): { foreign: number; enemyPlayers: number; travessias: number } {
  const s = game.state;
  let foreign = 0, enemyPlayers = 0, travessias = 0;
  for (const l of game.map.links[t]) {
    const o = s.terr[l.to].owner;
    if (o === p) continue;
    foreign++;
    if (o >= 0 && relation(s, p, o) === 'neutral') enemyPlayers++;
    if (l.sea && l.sectors[0].kind === 'travessia') travessias++;
  }
  return { foreign, enemyPlayers, travessias };
}

function countType(game: Game, own: number[], type: BuildingType): number {
  return own.filter((t) => level(game.state.terr[t], type) > 0 || game.state.terr[t].buildings[type]?.work).length;
}

function buildOption(game: Game, p: number, prof: BotProfile): Option | null {
  const s = game.state;
  const pl = s.players[p];
  if (pl.treasury < 150) return null;
  const own = ownedBy(game, p);
  const buffer = 50 + own.length * 3;
  let best: Option | null = null;
  prof.buildPrefs.forEach((type, rank) => {
    const pick = siteFor(game, p, type, own);
    if (!pick) return;
    const pv = previewBuild(game, p, pick.t, type);
    if (!pv.ok || pv.cost + buffer > pl.treasury) return;
    const score = prof.build * pick.want * (1 - rank * 0.07) * Math.min(1.3, pl.treasury / (pv.cost * 1.8));
    if (!best || score > best.score) {
      best = {
        kind: 'build',
        score,
        cmd: { type: 'build', territory: pick.t, building: type },
        why: `construiu ${BUILDINGS[type].name}${pv.toLevel > 1 ? ` (nível ${pv.toLevel})` : ''} em ${territoryName(game, pick.t)} por ${fmt(pv.cost)}: ${pick.why}`,
      };
    }
  });
  return best;
}

function siteFor(game: Game, p: number, type: BuildingType, own: number[]): { t: number; want: number; why: string } | null {
  const s = game.state;
  const n = own.length;
  const have = countType(game, own, type);
  const free = (t: number) => {
    const st = s.terr[t];
    const types = Object.values(st.buildings).filter((b) => b && (b.level > 0 || b.work)).length;
    const lv = level(st, type);
    return !st.buildings[type]?.work && lv < BUILDINGS[type].levels.length && (lv > 0 || types < 3);
  };
  const bestBy = (list: number[], f: (t: number) => number) => {
    let b = -1, bv = -Infinity;
    for (const t of list) { if (!free(t)) continue; const v = f(t); if (v > bv) { bv = v; b = t; } }
    return b;
  };
  switch (type) {
    case 'urban_center': {
      const t = bestBy(own, (x) => s.terr[x].pop * (1 - 0.3 * level(s.terr[x], 'urban_center')));
      if (t < 0) return null;
      return { t, want: have < Math.ceil(n / 4) ? 1 : 0.3, why: 'mais população e renda' };
    }
    case 'commercial_hub': {
      const t = bestBy(own, (x) => s.terr[x].pop * game.map.territories[x].econIndex * (s.terr[x].capital ? 1.5 : 1));
      if (t < 0) return null;
      return { t, want: have < Math.ceil(n / 5) ? 0.95 : 0.25, why: 'renda e vagas de rota comercial' };
    }
    case 'land_base': {
      const t = bestBy(own, (x) => neighborsInfo(game, p, x).foreign * 2 + Math.sqrt(s.terr[x].pop) - level(s.terr[x], 'land_base') * 3);
      if (t < 0) return null;
      return { t, want: have < 1 + Math.floor(n / 8) ? 0.9 : 0.15, why: 'mais reserva e ponto de mobilização na fronteira' };
    }
    case 'city_defense': {
      const threatened = own.filter((x) => neighborsInfo(game, p, x).enemyPlayers > 0);
      const list = threatened.length ? threatened : own.filter((x) => s.terr[x].capital);
      const t = bestBy(list, (x) => s.terr[x].pop + (s.terr[x].capital ? 50 : 0));
      if (t < 0) return null;
      return { t, want: threatened.length && have < Math.ceil(n / 6) ? 0.8 : 0.15, why: threatened.length ? 'fronteira com outra facção' : 'proteger a capital' };
    }
    case 'naval_base': {
      const coastal = own.filter((x) => game.map.territories[x].coastal);
      const t = bestBy(coastal, (x) => neighborsInfo(game, p, x).travessias * 3 + Math.sqrt(s.terr[x].pop));
      if (t < 0) return null;
      const landTargets = own.reduce((a, x) => a + game.map.links[x].filter((l) => !l.sea && s.terr[l.to].owner !== p).length, 0);
      const needSea = neighborsInfo(game, p, t).travessias > 0 && landTargets < 3;
      return { t, want: needSea ? 1.1 : have === 0 && n >= 6 ? 0.35 : 0.1, why: needSea ? 'abrir travessias marítimas' : 'rotas e velocidade no mar' };
    }
    case 'air_base': {
      if (n < 14 || have > 0) return null;
      const t = bestBy(own, (x) => (s.terr[x].capital ? 10 : 0) + neighborsInfo(game, p, x).foreign);
      if (t < 0) return null;
      return { t, want: s.players[p].treasury > 900 ? 0.5 : 0.1, why: 'ligação rápida entre frentes' };
    }
  }
}

// ------------------------------------------------------------ comércio

function tradeOption(game: Game, p: number, prof: BotProfile): Option | null {
  const s = game.state;
  const pl = s.players[p];
  if ((pl.botMemory.tradeNext ?? 0) > s.timeS) return null;
  pl.botMemory.tradeNext = s.timeS + 12;
  if (routesOf(game, p).length >= tradeSlots(game, p)) return null;
  const own = ownedBy(game, p).filter((t) => isEntrepot(game, t));
  const partners = [...own];
  for (const a of alliesOf(s, p)) partners.push(...ownedBy(game, a).filter((t) => isEntrepot(game, t)).slice(0, 6));
  let best: { a: number; b: number; value: number } | null = null;
  for (const a of own.slice(0, 8)) {
    for (const b of partners.slice(0, 14)) {
      if (a === b) continue;
      const pv = previewTrade(game, p, a, b);
      if (pv.ok && (!best || pv.value > best.value)) best = { a, b, value: pv.value };
    }
  }
  if (!best || best.value < RULES.trade.upkeep * 3) return null;
  return {
    kind: 'trade',
    score: (0.35 + 0.35 * prof.build + 0.2 * prof.diplomacy) * Math.min(1.4, best.value / 1.2),
    cmd: { type: 'trade_create', a: best.a, b: best.b },
    why: `abriu rota ${territoryName(game, best.a)}–${territoryName(game, best.b)} (+${dec(best.value, 1)}/s)`,
  };
}

// ------------------------------------------------------------ reforço

function reinforceOption(game: Game, p: number, prof: BotProfile): Option | null {
  const s = game.state;
  const pl = s.players[p];
  if (pl.reserve < 40 || pl.treasury < 30) return null;
  // mantém a maior parte da reserva livre: respostas chegam pela mobilização
  const ri = reserveInfo(game, p);
  const stationLimit = (0.15 + 0.3 * prof.defend) * ri.total;
  if (ri.stationed >= stationLimit) return null;
  let best: { t: number; v: number; room: number } | null = null;
  for (const t of ownedBy(game, p)) {
    const ni = neighborsInfo(game, p, t);
    if (!ni.enemyPlayers) continue;
    const st = s.terr[t];
    const cap = guardCap(game, t);
    const def = 1 - st.guard / cap;
    const v = def * (1 + Math.sqrt(st.pop) / 3) * (st.capital ? 1.6 : 1) * Math.min(3, ni.enemyPlayers);
    if (!best || v > best.v) best = { t, v, room: cap - st.guard };
  }
  if (!best || best.room < 10) return null;
  const amount = Math.floor(Math.min(pl.reserve * (0.15 + 0.25 * prof.defend), best.room, stationLimit - ri.stationed));
  const pv = previewTransfer(game, p, 'reserve', best.t, amount);
  if (!pv.ok || amount < 8) return null;
  return {
    kind: 'reinforce',
    score: prof.defend * 0.45 * Math.min(1.5, best.v),
    cmd: { type: 'transfer', kind: 'reserve', to: best.t, amount },
    why: `reforçou ${territoryName(game, best.t)} com ${fmt(amount)} (fronteira com outra facção)`,
  };
}

// ------------------------------------------------------------ diplomacia

function diplomacyOption(game: Game, p: number, prof: BotProfile): Option | null {
  const s = game.state;
  const pl = s.players[p];
  if ((pl.botMemory.dipNext ?? 0) > s.timeS) return null;
  pl.botMemory.dipNext = s.timeS + 25 + rand(s) * 20;
  const mine = countOwned(game, p);
  const goal = s.settings.dominationShare;
  // competitivo abandona aliado perto de vencer
  if (prof.id === 'competitivo') {
    for (const al of s.alliances) {
      if (al.status !== 'active' || !al.members.includes(p)) continue;
      const other = al.members[0] === p ? al.members[1] : al.members[0];
      if (countOwned(game, other) / game.map.playable.length > goal * 0.6) {
        return { kind: 'diplomacy', score: 0.9, cmd: { type: 'end_alliance', allianceId: al.id }, why: `rompeu com ${s.players[other].name}, que se aproximava da vitória` };
      }
    }
  }
  // sem alvos: aliança que bloqueia toda a expansão é rompida pelos ambiciosos
  if (prof.expand >= 0.55 && s.timeS > 240) {
    const blockers = new Map<number, number>();
    let open = 0;
    for (const t of ownedBy(game, p)) {
      for (const l of game.map.links[t]) {
        const o = s.terr[l.to].owner;
        if (o === p) continue;
        const rel = relation(s, p, o);
        if (rel === 'neutral') open++;
        else if (rel === 'ally') blockers.set(o, (blockers.get(o) ?? 0) + 1);
      }
    }
    if (open === 0 && blockers.size) {
      const [who] = [...blockers.entries()].sort((a, b) => b[1] - a[1])[0];
      const al = s.alliances.find((a) => a.status === 'active' && a.members.includes(p) && a.members.includes(who));
      if (al) return { kind: 'diplomacy', score: 0.6 + 0.4 * prof.expand, cmd: { type: 'end_alliance', allianceId: al.id }, why: `rompeu com ${s.players[who].name}: a aliança fechava todas as fronteiras` };
    }
  }
  if (prof.diplomacy < 0.3 || s.timeS < RULES.diplomacy.botFirstProposalS) return null;
  // só negocia com quem está por perto: fronteira direta ou a um território
  // de distância. Ninguém recebe propostas de facções que nem conhece.
  const near = new Set<number>();
  for (const t of ownedBy(game, p)) {
    for (const l of game.map.links[t]) {
      const o = s.terr[l.to].owner;
      if (o >= 0 && o !== p) near.add(o);
      for (const l2 of game.map.links[l.to]) {
        const o2 = s.terr[l2.to].owner;
        if (o2 >= 0 && o2 !== p) near.add(o2);
      }
    }
  }
  // e não insiste com quem já tem uma proposta pendente de alguém
  const busy = new Set(s.proposals.filter((x) => x.kind === 'alliance' || x.kind === 'nap').map((x) => x.to));
  const candidates = [...near].filter((o) => !s.players[o].eliminated && relation(s, p, o) === 'neutral' && !busy.has(o));
  if (!candidates.length) return null;
  if (alliesOf(s, p).length < maxAllies(game, p)) {
    const pick = candidates
      .filter((o) => s.players[o].reputation > -40 && countOwned(game, o) / game.map.playable.length < goal * 0.5)
      .sort((a, b) => countOwned(game, a) - countOwned(game, b))[0];
    if (pick !== undefined) {
      return { kind: 'diplomacy', score: prof.diplomacy * 0.55, cmd: { type: 'propose', to: pick, kind: 'alliance' }, why: `propôs aliança a ${s.players[pick].name}` };
    }
  }
  const strong = candidates.filter((o) => countOwned(game, o) > mine * 1.3).sort((a, b) => countOwned(game, b) - countOwned(game, a))[0];
  if (strong !== undefined) {
    return { kind: 'diplomacy', score: (prof.defend + prof.diplomacy) * 0.25, cmd: { type: 'propose', to: strong, kind: 'nap', durationS: RULES.diplomacy.napDurationsS[0] }, why: `propôs não agressão a ${s.players[strong].name}, mais forte` };
  }
  return null;
}

// ------------------------------------------------------------ estabilidade

function stabilizeOption(game: Game, p: number, prof: BotProfile): Option | null {
  const s = game.state;
  const pl = s.players[p];
  if (pl.treasury < 450) return null;
  let best = -1, bv = 0;
  for (const t of ownedBy(game, p)) {
    const st = s.terr[t];
    if (st.stability >= 50) continue;
    const v = (60 - st.stability) * Math.sqrt(st.pop + 0.1);
    if (v > bv) { bv = v; best = t; }
  }
  if (best < 0) return null;
  const amount = Math.floor(Math.min(pl.treasury * 0.15, (70 - s.terr[best].stability) * RULES.mobility.fundsPerStability));
  if (amount < 30) return null;
  return {
    kind: 'stabilize',
    score: 0.3 + 0.2 * prof.build,
    cmd: { type: 'invest_stability', territory: best, amount },
    why: `investiu ${fmt(amount)} em estabilidade em ${territoryName(game, best)}`,
  };
}

// ------------------------------------------------------------ mobilização paga

function mobilizeOption(game: Game, p: number, prof: BotProfile): Option | null {
  const s = game.state;
  const pl = s.players[p];
  const n = countOwned(game, p);
  const buffer = 250 + 12 * n;
  if (pl.treasury < buffer + 60) return null;
  const ri = reserveInfo(game, p);
  if (ri.total / ri.cap > 0.85) return null;
  const budget = (pl.treasury - buffer) * 0.5;
  let amount = Math.floor(Math.min(ri.cap * 0.9 - ri.total, budget / RULES.reserve.buyBase));
  while (amount > 5 && buyReserveCost(game, p, amount) > budget) amount = Math.floor(amount * 0.8);
  if (amount < 10) return null;
  return {
    kind: 'mobilize',
    score: 0.25 + 0.45 * Math.max(prof.expand, prof.defend) * (1 - ri.total / ri.cap),
    cmd: { type: 'buy_reserve', amount },
    why: `mobilizou ${fmt(amount)} de reserva por ${fmt(buyReserveCost(game, p, amount))} de tesouro`,
  };
}
