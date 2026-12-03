// Laço de simulação de passo fixo. A ordem dos sistemas é fixa para que a
// partida seja determinística dada a semente e a sequência de comandos.
import { RULES } from '../config/rules';
import { stepBots } from '../bots/brain';
import { stepConstruction } from '../systems/construction';
import { stepDiplomacy } from '../systems/diplomacy';
import { applyDisputeArrival, stepDisputes } from '../systems/disputes';
import { computeEcon, stepEconomy } from '../systems/economy';
import { applyTerritoryArrival, stepTransfers } from '../systems/mobility';
import { conquer } from '../systems/territory';
import { stepTrade } from '../systems/trade';
import { stepPowers } from '../systems/powers';
import { stepVictory } from '../systems/victory';
import type { Game } from './core';

export function stepGame(game: Game, dt: number = RULES.tick.dt): void {
  const s = game.state;
  if (s.phase !== 'running') return;
  const prevSec = Math.floor(s.timeS);
  s.tick += 1;
  s.timeS = Math.round((s.timeS + dt) * 1000) / 1000;
  const newSec = Math.floor(s.timeS) !== prevSec;

  const inDispute = new Set<number>();
  for (const d of s.disputes) if (d.status === 'active') inDispute.add(d.target);

  computeEcon(game);
  stepEconomy(game, dt, inDispute);
  stepPowers(game, dt, inDispute);
  stepConstruction(game, dt);
  stepTransfers(game, (tr) => {
    if (!applyDisputeArrival(game, tr)) applyTerritoryArrival(game, tr);
  }, true);
  stepDisputes(game, dt, (t, owner, d) => conquer(game, t, owner, d));
  if (newSec) {
    stepTrade(game, Math.floor(s.timeS) % 5 === 0);
    stepDiplomacy(game, 1);
    stepVictory(game);
  }
  if (s.phase === 'running') stepBots(game);
}

/** Avança vários segundos de uma vez (testes e simulação). */
export function advance(game: Game, seconds: number): void {
  const n = Math.round(seconds / RULES.tick.dt);
  for (let i = 0; i < n && game.state.phase === 'running'; i++) stepGame(game);
}
