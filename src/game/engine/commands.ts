// Intenções (comandos) que jogadores e bots enviam ao motor. Toda mudança de
// estado feita por uma facção passa por aqui e é validada pelo motor — o
// mesmo caminho que um servidor autoritativo usaria no multijogador.
import { BUILDINGS, type BuildingType } from '../config/buildings';
import type { ProposalKind } from '../state/types';
import { cancelBuild, demolish, startBuild } from '../systems/construction';
import { answerProposal, endAlliance, propose, sendAllyFunds, toggleVision } from '../systems/diplomacy';
import { cancelDispute, investStability, respond, startDispute } from '../systems/disputes';
import { releaseGuard, sendTransfer } from '../systems/mobility';
import { buyReserve } from '../systems/economy';
import { createTrade, removeTrade } from '../systems/trade';
import { activatePower } from '../systems/powers';
import { clamp, fail, ok, type Game, type Result } from './core';
import { chooseStart } from './create';

export type Command =
  | { type: 'choose_start'; territory: number }
  | { type: 'build'; territory: number; building: BuildingType }
  | { type: 'cancel_build'; territory: number; building: BuildingType }
  | { type: 'demolish'; territory: number; building: BuildingType }
  | { type: 'dispute'; target: number; sectorId: string; commit: number }
  | { type: 'respond'; disputeId: string; amount: number }
  | { type: 'retreat'; disputeId: string }
  | { type: 'invest_stability'; territory: number; amount: number }
  | { type: 'transfer'; kind: 'reserve' | 'funds'; to: number; amount: number }
  | { type: 'release_guard'; territory: number; amount: number }
  | { type: 'trade_create'; a: number; b: number }
  | { type: 'trade_remove'; routeId: string }
  | { type: 'propose'; to: number; kind: ProposalKind; durationS?: number; amount?: number; disputeId?: string }
  | { type: 'answer'; proposalId: string; accept: boolean }
  | { type: 'end_alliance'; allianceId: string }
  | { type: 'toggle_vision'; allianceId: string }
  | { type: 'ally_funds'; to: number; amount: number }
  | { type: 'auto_defense'; share: number }
  | { type: 'buy_reserve'; amount: number }
  | { type: 'power'; target?: number };

const int = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.floor(x) : NaN);

/** Campos numéricos: se vierem, precisam ser números finitos (nada de NaN, texto ou Infinity). */
const NUMERIC_FIELDS = ['territory', 'target', 'commit', 'amount', 'to', 'a', 'b', 'share', 'durationS'];
const isBuilding = (b: unknown): b is BuildingType => typeof b === 'string' && b in BUILDINGS;

/** Valida a forma do comando (vindo da rede, por exemplo) e executa. */
export function applyCommand(game: Game, p: number, cmd: Command): Result {
  const s = game.state;
  const pl = s.players[p];
  if (!pl) return fail('Facção inválida.');
  if (!cmd || typeof cmd !== 'object') return fail('Comando inválido.');
  for (const k of NUMERIC_FIELDS) {
    const v = (cmd as unknown as Record<string, unknown>)[k];
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) return fail('Comando inválido.');
  }
  if (cmd.type === 'choose_start') return chooseStart(game, p, int(cmd.territory));
  if (s.phase !== 'running') return fail(s.phase === 'ended' ? 'A partida terminou.' : 'A partida ainda não começou.');
  if (pl.eliminated) return fail('Sua facção foi eliminada.');
  const t = (x: number) => (Number.isInteger(x) && x >= 0 && x < game.map.territories.length ? x : -1);
  switch (cmd.type) {
    case 'build':
      if (!isBuilding(cmd.building) || t(cmd.territory) < 0) return fail('Comando inválido.');
      return startBuild(game, p, cmd.territory, cmd.building);
    case 'cancel_build':
      if (!isBuilding(cmd.building) || t(cmd.territory) < 0) return fail('Comando inválido.');
      return cancelBuild(game, p, cmd.territory, cmd.building);
    case 'demolish':
      if (!isBuilding(cmd.building) || t(cmd.territory) < 0) return fail('Comando inválido.');
      return demolish(game, p, cmd.territory, cmd.building);
    case 'dispute':
      if (t(cmd.target) < 0 || typeof cmd.sectorId !== 'string') return fail('Comando inválido.');
      return startDispute(game, p, cmd.target, cmd.sectorId, int(cmd.commit));
    case 'respond':
      return respond(game, p, String(cmd.disputeId), int(cmd.amount));
    case 'retreat':
      return cancelDispute(game, p, String(cmd.disputeId));
    case 'invest_stability':
      if (t(cmd.territory) < 0) return fail('Comando inválido.');
      return investStability(game, p, cmd.territory, int(cmd.amount));
    case 'transfer':
      if (t(cmd.to) < 0 || (cmd.kind !== 'reserve' && cmd.kind !== 'funds')) return fail('Comando inválido.');
      return sendTransfer(game, p, cmd.kind, cmd.to, int(cmd.amount));
    case 'release_guard':
      if (t(cmd.territory) < 0) return fail('Comando inválido.');
      return releaseGuard(game, p, cmd.territory, int(cmd.amount));
    case 'trade_create':
      if (t(cmd.a) < 0 || t(cmd.b) < 0) return fail('Comando inválido.');
      return createTrade(game, p, cmd.a, cmd.b);
    case 'trade_remove':
      return removeTrade(game, p, String(cmd.routeId));
    case 'propose':
      return propose(game, p, int(cmd.to), cmd.kind, { durationS: cmd.durationS, amount: cmd.amount, disputeId: cmd.disputeId });
    case 'answer':
      return answerProposal(game, p, String(cmd.proposalId), !!cmd.accept);
    case 'end_alliance':
      return endAlliance(game, p, String(cmd.allianceId));
    case 'toggle_vision':
      return toggleVision(game, p, String(cmd.allianceId));
    case 'ally_funds':
      return sendAllyFunds(game, p, int(cmd.to), int(cmd.amount));
    case 'buy_reserve':
      return buyReserve(game, p, int(cmd.amount));
    case 'power':
      return activatePower(game, p, cmd.target === undefined ? -1 : int(cmd.target));
    case 'auto_defense':
      pl.autoDefense = clamp(Number(cmd.share) || 0, 0, 0.8);
      return ok();
  }
  return fail('Comando desconhecido.');
}
