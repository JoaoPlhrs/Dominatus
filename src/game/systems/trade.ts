// Rotas comerciais entre entrepostos próprios ou de aliados. Rendem tesouro
// às duas pontas enquanto o caminho estiver livre; a passagem perdida
// interrompe a rota até haver outro caminho.
import { BUILDINGS, effectAt } from '../config/buildings';
import { RULES } from '../config/rules';
import { dec, fail, fmt, isAlly, logEvent, nextId, ok, playerName, territoryName, type Game, type Result } from '../engine/core';
import type { TradeRouteState } from '../state/types';
import { level } from './formulas';
import { passableFor, planTravel, type TravelPlan } from './mobility';
import { mod } from './powers';

export function isEntrepot(game: Game, t: number): boolean {
  const st = game.state.terr[t];
  return st.capital || level(st, 'commercial_hub') > 0 || level(st, 'naval_base') > 0;
}

export function tradeSlots(game: Game, p: number): number {
  let n = 1;
  for (const t of game.map.playable) {
    const st = game.state.terr[t];
    if (st.owner === p) n += effectAt(BUILDINGS.commercial_hub.effects.tradeSlots, level(st, 'commercial_hub'));
  }
  const extra = mod(game, p, 'tradeSlots');
  return Math.max(0, Math.min(RULES.trade.maxPerPlayer + Math.max(0, extra), n + extra));
}

export function routesOf(game: Game, p: number): TradeRouteState[] {
  return game.state.tradeRoutes.filter((r) => r.ownerA === p);
}

function pathLength(path: number[]): number {
  let L = 0;
  for (let i = 2; i < path.length; i += 2) L += Math.hypot(path[i] - path[i - 2], path[i + 1] - path[i - 1]);
  return L;
}

function endBonus(game: Game, t: number): number {
  const st = game.state.terr[t];
  return effectAt(BUILDINGS.commercial_hub.effects.tradeValue, level(st, 'commercial_hub'))
    + effectAt(BUILDINGS.naval_base.effects.tradeValue, level(st, 'naval_base'));
}

export function routeValue(game: Game, a: number, b: number, length: number, ally: boolean): number {
  const T = RULES.trade;
  const base = Math.min(T.maxValue, T.baseValue + (T.perThousandUnits * length) / 1000);
  return base * (1 + endBonus(game, a)) * (1 + endBonus(game, b)) * (ally ? 1 + T.allyBonus : 1);
}

export interface TradePreview {
  ok: boolean;
  reason: string;
  value: number;
  length: number;
  mode: TradeRouteState['mode'];
  plan: TravelPlan | null;
  used: number;
  slots: number;
  upkeep: number;
  partner: number;
}

export function previewTrade(game: Game, p: number, a: number, b: number): TradePreview {
  const s = game.state;
  const used = routesOf(game, p).length;
  const slots = tradeSlots(game, p);
  const base: TradePreview = { ok: false, reason: '', value: 0, length: 0, mode: 'land', plan: null, used, slots, upkeep: RULES.trade.upkeep, partner: -1 };
  if (a === b) return { ...base, reason: 'Escolha dois entrepostos diferentes.' };
  const sa = s.terr[a], sb = s.terr[b];
  if (!sa || !sb) return { ...base, reason: 'Território inválido.' };
  if (sa.owner !== p) return { ...base, reason: 'A rota precisa partir de um território seu.' };
  if (!isEntrepot(game, a)) return { ...base, reason: `${territoryName(game, a)} não é entreposto (capital, centro comercial ou base naval).` };
  const partner = sb.owner;
  if (partner !== p && !(partner >= 0 && isAlly(s, p, partner))) return { ...base, reason: 'O destino precisa ser seu ou de um aliado.' };
  if (!isEntrepot(game, b)) return { ...base, partner, reason: `${territoryName(game, b)} não é entreposto (capital, centro comercial ou base naval).` };
  if (s.tradeRoutes.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a))) return { ...base, partner, reason: 'Já existe uma rota entre esses dois pontos.' };
  const perEnd = (t: number) => s.tradeRoutes.filter((r) => r.a === t || r.b === t).length;
  if (perEnd(a) >= 3 || perEnd(b) >= 3) return { ...base, partner, reason: 'Cada entreposto aceita no máximo 3 rotas.' };
  const plan = planTravel(game, p, [a], b, { extraPassable: [b] });
  if (!plan) return { ...base, partner, reason: 'Sem caminho por territórios próprios ou aliados (travessias exigem base naval).' };
  const length = pathLength(plan.path);
  const value = routeValue(game, a, b, length, partner !== p);
  const mode: TradeRouteState['mode'] = plan.mode === 'air' ? 'land' : plan.mode;
  const res: TradePreview = { ...base, ok: true, value, length, mode, plan, partner };
  if (used >= slots) return { ...res, ok: false, reason: slots === 1 ? 'A única vaga de rota está em uso. Centros comerciais abrem mais vagas.' : `Todas as ${slots} vagas de rota estão em uso. Centros comerciais abrem mais vagas.` };
  return res;
}

export function createTrade(game: Game, p: number, a: number, b: number): Result {
  const pv = previewTrade(game, p, a, b);
  if (!pv.ok || !pv.plan) return fail(pv.reason);
  const s = game.state;
  const r: TradeRouteState = {
    id: nextId(s, 'r'),
    a, b,
    ownerA: p,
    ownerB: pv.partner,
    via: pv.plan.via,
    path: pv.plan.path,
    mode: pv.mode,
    length: pv.length,
    status: 'active',
    blockedReason: '',
    value: pv.value,
    createdS: s.timeS,
  };
  s.tradeRoutes.push(r);
  logEvent(game, 'trade', `${playerName(game, p)} abriu rota comercial ${territoryName(game, a)}–${territoryName(game, b)} (+${dec(pv.value, 1)}/s).`, [p, pv.partner].filter((x, i, arr) => x >= 0 && arr.indexOf(x) === i), a);
  return ok(r.id);
}

export function removeTrade(game: Game, p: number, routeId: string): Result {
  const s = game.state;
  const r = s.tradeRoutes.find((x) => x.id === routeId);
  if (!r) return fail('Rota não encontrada.');
  if (r.ownerA !== p && r.ownerB !== p) return fail('A rota não é sua.');
  s.tradeRoutes = s.tradeRoutes.filter((x) => x !== r);
  logEvent(game, 'trade', `Rota ${territoryName(game, r.a)}–${territoryName(game, r.b)} encerrada por ${playerName(game, p)}.`, [r.ownerA, r.ownerB].filter((x, i, arr) => x >= 0 && arr.indexOf(x) === i), r.a);
  return ok();
}

/** Verifica rotas: pontas, passagem e (periodicamente) novo caminho e valor. */
export function stepTrade(game: Game, replan: boolean): void {
  const s = game.state;
  const keep: TradeRouteState[] = [];
  for (const r of s.tradeRoutes) {
    const oa = s.terr[r.a].owner, ob = s.terr[r.b].owner;
    const partnerOk = ob === r.ownerA || (ob >= 0 && isAlly(s, r.ownerA, ob));
    if (oa !== r.ownerA || !partnerOk || !isEntrepot(game, r.a) || !isEntrepot(game, r.b)) {
      logEvent(game, 'trade', `Rota ${territoryName(game, r.a)}–${territoryName(game, r.b)} desfeita: uma das pontas deixou de ser entreposto disponível.`, [r.ownerA, r.ownerB].filter((x) => x >= 0));
      continue;
    }
    r.ownerB = ob;
    const passable = passableFor(game, r.ownerA);
    const broken = r.via.find((t) => t !== r.b && !passable(t));
    if (r.status === 'active' && broken !== undefined) {
      r.status = 'blocked';
      r.blockedReason = `Passagem perdida em ${territoryName(game, broken)}.`;
      logEvent(game, 'blocked', `Rota ${territoryName(game, r.a)}–${territoryName(game, r.b)} interrompida: ${r.blockedReason}`, [r.ownerA, r.ownerB].filter((x) => x >= 0), broken);
    }
    if (replan) {
      const plan = planTravel(game, r.ownerA, [r.a], r.b, { extraPassable: [r.b] });
      if (plan) {
        r.via = plan.via;
        r.path = plan.path;
        r.length = pathLength(plan.path);
        r.mode = plan.mode === 'air' ? 'land' : plan.mode;
        if (r.status === 'blocked') {
          r.status = 'active';
          r.blockedReason = '';
          logEvent(game, 'trade', `Rota ${territoryName(game, r.a)}–${territoryName(game, r.b)} retomada por outro caminho.`, [r.ownerA, r.ownerB].filter((x) => x >= 0), r.a);
        }
      }
      r.value = routeValue(game, r.a, r.b, r.length, r.ownerB !== r.ownerA);
    }
    keep.push(r);
  }
  s.tradeRoutes = keep;
}

export function tradeSummary(game: Game, p: number): string {
  const rs = game.state.tradeRoutes.filter((r) => r.ownerA === p || r.ownerB === p);
  const active = rs.filter((r) => r.status === 'active');
  return `rotas ativas: ${active.length} de ${rs.length}, ${fmt(active.reduce((x, r) => x + r.value, 0))}/s`;
}
