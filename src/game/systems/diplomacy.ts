// Diplomacia: propostas (aliança, não agressão, trégua, pedidos de tesouro e
// de apoio), alianças com janela de saída, tratados com prazo e
// transferências de tesouro entre aliados com limites contra abuso.
import { RULES } from '../config/rules';
import {
  allianceBetween, alliesOf, clamp, fail, fmt, logEvent, nextId, ok, playerName, relation, treatyBetween,
  type Game, type Result,
} from '../engine/core';
import type { ProposalKind, ProposalState } from '../state/types';
import { respond, truceDispute } from './disputes';
import { createTransfer, planTravel } from './mobility';
import { mod } from './powers';

export function maxAllies(game: Game, p = -1): number {
  return (game.map.playable.length <= 80 ? RULES.diplomacy.maxAlliesSmall : RULES.diplomacy.maxAlliesLarge) + mod(game, p, 'maxAllies');
}

export const PROPOSAL_LABEL: Record<ProposalKind, string> = {
  alliance: 'aliança',
  nap: 'tratado de não agressão',
  truce: 'trégua',
  funds_request: 'pedido de tesouro',
  support_request: 'pedido de apoio',
};

export interface ProposalOpts {
  durationS?: number;
  amount?: number;
  disputeId?: string;
}

function disputesBetween(game: Game, a: number, b: number) {
  return game.state.disputes.filter(
    (d) => (d.status === 'active' || d.status === 'preparing') && ((d.attacker === a && d.defender === b) || (d.attacker === b && d.defender === a)),
  );
}

export function checkProposal(game: Game, from: number, to: number, kind: ProposalKind, opts: ProposalOpts = {}): string {
  const s = game.state;
  const A = s.players[from], B = s.players[to];
  if (!A || !B || from === to) return 'Escolha outra facção.';
  if (A.eliminated || B.eliminated) return 'Facção eliminada.';
  if (s.proposals.some((p) => p.from === from && p.to === to && p.kind === kind)) return 'Já há uma proposta igual aguardando resposta.';
  if (s.proposals.filter((p) => p.from === from).length >= 3) return 'No máximo 3 propostas pendentes por vez.';
  const cd = A.cooldowns[`prop:${kind}:${to}`] ?? 0;
  if (s.timeS < cd) return `Proposta recusada há pouco: aguarde ${Math.ceil(cd - s.timeS)} s.`;
  const rel = relation(s, from, to);
  switch (kind) {
    case 'alliance': {
      if (rel === 'ally') return 'Vocês já são aliados.';
      if (rel === 'leaving') return 'A aliança anterior ainda está se encerrando.';
      if (s.timeS < A.allianceCooldownUntilS) return `Depois de romper uma aliança, aguarde ${Math.ceil(A.allianceCooldownUntilS - s.timeS)} s.`;
      const m = maxAllies(game, from);
      const mt = maxAllies(game, to);
      if (alliesOf(s, from).length >= m) return m === 1 ? 'Limite de uma aliança por vez.' : `Limite de ${m} alianças simultâneas.`;
      if (alliesOf(s, to).length >= mt) return `${B.name} já está no limite de ${mt === 1 ? 'uma aliança' : `${mt} alianças`}.`;
      return '';
    }
    case 'nap': {
      if (rel === 'ally' || rel === 'leaving') return 'Aliados não precisam de tratado de não agressão.';
      if (treatyBetween(s, from, to)) return 'Já há um tratado em vigor.';
      if (disputesBetween(game, from, to).length) return 'Há uma disputa em andamento entre vocês: proponha uma trégua.';
      const d = opts.durationS ?? RULES.diplomacy.napDurationsS[0];
      if (!RULES.diplomacy.napDurationsS.includes(d)) return 'Duração inválida.';
      return '';
    }
    case 'truce': {
      const d = s.disputes.find((x) => x.id === opts.disputeId);
      if (!d || (d.status !== 'active' && d.status !== 'preparing')) return 'Não há disputa em andamento para negociar.';
      if (!((d.attacker === from && d.defender === to) || (d.attacker === to && d.defender === from))) return 'A trégua precisa envolver os dois lados da disputa.';
      return '';
    }
    case 'funds_request': {
      if (rel !== 'ally') return 'Só é possível pedir tesouro a aliados.';
      if (!opts.amount || opts.amount < 1) return 'Escolha um valor.';
      return '';
    }
    case 'support_request': {
      if (rel !== 'ally') return 'Só é possível pedir apoio a aliados.';
      const d = s.disputes.find((x) => x.id === opts.disputeId);
      if (!d || (d.status !== 'active' && d.status !== 'preparing')) return 'Não há disputa em andamento.';
      if (d.attacker !== from && d.defender !== from) return 'Você não participa desta disputa.';
      if (d.attacker === to || d.defender === to) return 'O aliado já participa da disputa.';
      return '';
    }
  }
}

export function propose(game: Game, from: number, to: number, kind: ProposalKind, opts: ProposalOpts = {}): Result {
  const why = checkProposal(game, from, to, kind, opts);
  if (why) return fail(why);
  const s = game.state;
  const p: ProposalState = {
    id: nextId(s, 'p'),
    kind,
    from,
    to,
    createdS: s.timeS,
    expiresS: s.timeS + RULES.diplomacy.proposalTtlS,
    durationS: kind === 'nap' ? opts.durationS ?? RULES.diplomacy.napDurationsS[0] : 0,
    amount: Math.floor(opts.amount ?? 0),
    disputeId: opts.disputeId ?? '',
  };
  s.proposals.push(p);
  const extra = kind === 'nap' ? ` por ${Math.round(p.durationS / 60)} min` : kind === 'funds_request' ? ` de ${fmt(p.amount)}` : kind === 'support_request' ? ` de ${fmt(p.amount)} de reserva` : '';
  logEvent(game, 'diplomacy', `${playerName(game, from)} propôs ${PROPOSAL_LABEL[kind]}${extra} a ${playerName(game, to)}.`, [from, to]);
  return ok(p.id);
}

export function answerProposal(game: Game, p: number, proposalId: string, accept: boolean): Result {
  const s = game.state;
  const pr = s.proposals.find((x) => x.id === proposalId);
  if (!pr) return fail('A proposta expirou.');
  if (pr.to !== p) return fail('Esta proposta não é para você.');
  s.proposals = s.proposals.filter((x) => x !== pr);
  const A = playerName(game, pr.from), B = playerName(game, pr.to);
  if (!accept) {
    s.players[pr.from].cooldowns[`prop:${pr.kind}:${pr.to}`] = s.timeS + RULES.diplomacy.refuseCooldownS;
    logEvent(game, 'diplomacy', `${B} recusou ${PROPOSAL_LABEL[pr.kind]} de ${A}.`, [pr.from, pr.to]);
    return ok();
  }
  // revalida no momento do aceite (a situação pode ter mudado)
  const again = checkProposalOnAccept(game, pr);
  if (again) {
    logEvent(game, 'diplomacy', `${PROPOSAL_LABEL[pr.kind][0].toUpperCase()}${PROPOSAL_LABEL[pr.kind].slice(1)} entre ${A} e ${B} não pôde ser concluída: ${again}`, [pr.from, pr.to]);
    return fail(again);
  }
  switch (pr.kind) {
    case 'alliance': {
      for (const d of disputesBetween(game, pr.from, pr.to)) truceDispute(game, d);
      s.treaties = s.treaties.filter((t) => t !== treatyBetween(s, pr.from, pr.to));
      s.alliances.push({ id: nextId(s, 'a'), members: [pr.from, pr.to], status: 'active', createdS: s.timeS, endsS: 0, sharedVision: true });
      logEvent(game, 'alliance', `${A} e ${B} formaram uma aliança. Territórios de um passam a ser caminho para o outro; a visão é compartilhada.`, [pr.from, pr.to]);
      break;
    }
    case 'nap': {
      s.treaties.push({ id: nextId(s, 't'), kind: 'nap', members: [pr.from, pr.to], startS: s.timeS, endS: s.timeS + pr.durationS });
      logEvent(game, 'treaty', `${A} e ${B} assinaram não agressão por ${Math.round(pr.durationS / 60)} min.`, [pr.from, pr.to]);
      break;
    }
    case 'truce': {
      const d = s.disputes.find((x) => x.id === pr.disputeId)!;
      truceDispute(game, d);
      s.treaties = s.treaties.filter((t) => t !== treatyBetween(s, pr.from, pr.to));
      s.treaties.push({ id: nextId(s, 't'), kind: 'truce', members: [pr.from, pr.to], startS: s.timeS, endS: s.timeS + RULES.diplomacy.truceNapS });
      logEvent(game, 'treaty', `Trégua entre ${A} e ${B}: a disputa foi encerrada e ${Math.round(RULES.diplomacy.truceReturn * 100)}% da força restante voltou. Sem disputas entre os dois por ${RULES.diplomacy.truceNapS} s.`, [pr.from, pr.to]);
      break;
    }
    case 'funds_request': {
      const amount = Math.min(pr.amount, Math.floor(s.players[pr.to].treasury * RULES.diplomacy.fundsTransferMaxShare));
      const r = sendAllyFunds(game, pr.to, pr.from, amount);
      if (!r.ok) return r;
      break;
    }
    case 'support_request': {
      const amount = Math.min(pr.amount, Math.floor(s.players[pr.to].reserve * RULES.diplomacy.supportMaxShare));
      const r = respond(game, pr.to, pr.disputeId, amount);
      if (!r.ok) return r;
      break;
    }
  }
  return ok();
}

function checkProposalOnAccept(game: Game, pr: ProposalState): string {
  const s = game.state;
  if (s.players[pr.from].eliminated || s.players[pr.to].eliminated) return 'facção eliminada.';
  if (pr.kind === 'alliance') {
    if (allianceBetween(s, pr.from, pr.to)) return 'já existe uma aliança.';
    if (alliesOf(s, pr.from).length >= maxAllies(game, pr.from) || alliesOf(s, pr.to).length >= maxAllies(game, pr.to)) return 'limite de alianças atingido.';
  }
  if (pr.kind === 'truce' || pr.kind === 'support_request') {
    const d = s.disputes.find((x) => x.id === pr.disputeId);
    if (!d || (d.status !== 'active' && d.status !== 'preparing')) return 'a disputa já terminou.';
  }
  if (pr.kind === 'funds_request' || pr.kind === 'support_request') {
    if (relation(s, pr.from, pr.to) !== 'ally') return 'não são mais aliados.';
  }
  return '';
}

export function endAlliance(game: Game, p: number, allianceId: string): Result {
  const s = game.state;
  const al = s.alliances.find((a) => a.id === allianceId);
  if (!al || !al.members.includes(p)) return fail('Aliança não encontrada.');
  if (al.status === 'ending') return fail('A aliança já está se encerrando.');
  al.status = 'ending';
  al.endsS = s.timeS + RULES.diplomacy.exitWindowS;
  const pl = s.players[p];
  pl.reputation = clamp(pl.reputation + RULES.diplomacy.breakReputation, -100, 50);
  pl.allianceCooldownUntilS = s.timeS + RULES.diplomacy.breakCooldownS;
  const other = al.members[0] === p ? al.members[1] : al.members[0];
  logEvent(
    game,
    'alliance',
    `${pl.name} encerrou a aliança com ${playerName(game, other)}. Por ${RULES.diplomacy.exitWindowS} s nenhum dos dois pode iniciar disputas contra o outro. Reputação de ${pl.name}: ${Math.round(pl.reputation)}.`,
    [p, other],
  );
  return ok();
}

export function toggleVision(game: Game, p: number, allianceId: string): Result {
  const al = game.state.alliances.find((a) => a.id === allianceId);
  if (!al || !al.members.includes(p) || al.status !== 'active') return fail('Aliança não encontrada.');
  al.sharedVision = !al.sharedVision;
  logEvent(game, 'alliance', `${playerName(game, p)} ${al.sharedVision ? 'abriu' : 'fechou'} a visão compartilhada da aliança.`, [...al.members]);
  return ok();
}

export interface AllyFundsPreview { ok: boolean; reason: string; max: number; seconds: number }

export function previewAllyFunds(game: Game, p: number, to: number, amount: number): AllyFundsPreview {
  const s = game.state;
  const D = RULES.diplomacy;
  const pl = s.players[p];
  const none = (reason: string, max = 0): AllyFundsPreview => ({ ok: false, reason, max, seconds: 0 });
  if (!s.players[to] || relation(s, p, to) !== 'ally') return none('Só é possível enviar tesouro a aliados.');
  if (pl.capital < 0 || s.players[to].capital < 0) return none('Sem capital para enviar ou receber.');
  const recent = pl.fundsSent.filter((x) => s.timeS - x.tS < D.fundsTransferWindowS).reduce((a, x) => a + x.amount, 0);
  const max = Math.max(0, Math.floor(Math.min(pl.treasury * D.fundsTransferMaxShare, D.fundsTransferWindowMax - recent)));
  if (s.timeS - pl.lastFundsTransferS < D.fundsTransferCooldownS) return none(`Aguarde ${Math.ceil(D.fundsTransferCooldownS - (s.timeS - pl.lastFundsTransferS))} s entre envios.`, max);
  const seconds = allyFundsSeconds(game, p, to);
  if (!(amount >= 1)) return { ok: false, reason: 'Escolha um valor.', max, seconds };
  if (amount > max) return { ok: false, reason: `Máximo agora: ${fmt(max)} (até ${Math.round(D.fundsTransferMaxShare * 100)}% do tesouro e ${fmt(D.fundsTransferWindowMax)} a cada ${D.fundsTransferWindowS / 60} min).`, max, seconds };
  return { ok: true, reason: '', max, seconds };
}

function allyFundsSeconds(game: Game, p: number, to: number): number {
  const s = game.state;
  const a = game.map.territories[s.players[p].capital], b = game.map.territories[s.players[to].capital];
  return Math.max(3, Math.hypot(a.lx - b.lx, a.ly - b.ly) / (game.map.landUnitsPerS * 1.5));
}

export function sendAllyFunds(game: Game, p: number, to: number, amount: number): Result {
  const pv = previewAllyFunds(game, p, to, amount);
  if (!pv.ok) return fail(pv.reason);
  const s = game.state;
  const pl = s.players[p];
  const from = pl.capital, dest = s.players[to].capital;
  const plan = planTravel(game, p, [from], dest, { extraPassable: [dest] });
  const a = game.map.territories[from], b = game.map.territories[dest];
  const route = plan ?? { seconds: pv.seconds, via: [from, dest], path: [a.lx, a.ly, b.lx, b.ly], mode: 'mixed' as const, airBase: -1 };
  pl.treasury -= amount;
  pl.lastFundsTransferS = s.timeS;
  pl.fundsSent.push({ tS: s.timeS, amount });
  pl.fundsSent = pl.fundsSent.filter((x) => s.timeS - x.tS < RULES.diplomacy.fundsTransferWindowS);
  const tr = createTransfer(game, p, 'ally_funds', amount, { ...route, seconds: Math.min(route.seconds, pv.seconds * 1.5) }, { recipient: to });
  logEvent(game, 'diplomacy', `${pl.name} despachou ${fmt(amount)} de tesouro para ${playerName(game, to)}.`, [p, to]);
  return ok(tr.id);
}

/** Prazos: propostas, janelas de saída, tratados e reputação. Chamado a cada segundo. */
export function stepDiplomacy(game: Game, dt: number): void {
  const s = game.state;
  const expired = s.proposals.filter((p) => s.timeS >= p.expiresS);
  if (expired.length) {
    s.proposals = s.proposals.filter((p) => s.timeS < p.expiresS);
    for (const p of expired) {
      // silêncio conta como recusa: o proponente espera antes de insistir
      s.players[p.from].cooldowns[`prop:${p.kind}:${p.to}`] = s.timeS + RULES.diplomacy.refuseCooldownS;
      logEvent(game, 'diplomacy', `A proposta de ${PROPOSAL_LABEL[p.kind]} de ${playerName(game, p.from)} a ${playerName(game, p.to)} expirou sem resposta.`, [p.from, p.to]);
    }
  }
  s.alliances = s.alliances.filter((a) => {
    if (a.status === 'ending' && s.timeS >= a.endsS) {
      logEvent(game, 'alliance', `Fim da aliança entre ${playerName(game, a.members[0])} e ${playerName(game, a.members[1])}.`, [...a.members]);
      return false;
    }
    return true;
  });
  s.treaties = s.treaties.filter((t) => {
    if (s.timeS >= t.endS) {
      logEvent(game, 'treaty', `Terminou o ${t.kind === 'nap' ? 'tratado de não agressão' : 'período de trégua'} entre ${playerName(game, t.members[0])} e ${playerName(game, t.members[1])}.`, [...t.members]);
      return false;
    }
    return true;
  });
  const rec = (RULES.diplomacy.reputationRecoveryPerMin / 60) * dt;
  for (const pl of s.players) if (pl.reputation < 0) pl.reputation = Math.min(0, pl.reputation + rec);
}
