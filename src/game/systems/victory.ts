// Condições de vitória: domínio (meta configurável, mantida por um tempo),
// eliminação e, ao fim do tempo limite, pontuação.
import { RULES } from '../config/rules';
import { alliesOf, dec, logEvent, playerName, plural, type Game } from '../engine/core';
import type { WinnerInfo } from '../state/types';

export interface ScoreRow {
  player: number;
  territories: number;
  share: number;
  income: number;
  population: number;
  stability: number;
  score: number;
}

/** Pontuação explicável: participação em territórios, renda, estabilidade e população. */
export function scoreboard(game: Game): ScoreRow[] {
  const s = game.state;
  const n = s.players.length;
  const terr = new Array<number>(n).fill(0);
  const pop = new Array<number>(n).fill(0);
  const stab = new Array<number>(n).fill(0);
  for (const t of game.map.playable) {
    const st = s.terr[t];
    if (st.owner < 0) continue;
    terr[st.owner]++;
    pop[st.owner] += st.pop;
    stab[st.owner] += st.stability;
  }
  const alive = s.players.map((p, i) => (p.eliminated ? -1 : i)).filter((i) => i >= 0);
  const sum = (arr: number[]) => alive.reduce((a, i) => a + Math.max(0, arr[i]), 0) || 1;
  const income = s.players.map((p) => Math.max(0, p.econ.territories + p.econ.trade));
  const totT = sum(terr), totI = sum(income), totP = sum(pop);
  const w = RULES.victory.scoreWeights;
  const rows: ScoreRow[] = s.players.map((pl, i) => {
    const avgStab = terr[i] ? stab[i] / terr[i] : 0;
    const share = terr[i] / game.map.playable.length;
    const score = pl.eliminated
      ? 0
      : 100 * (w.territory * (terr[i] / totT) + w.economy * (income[i] / totI) + w.population * (pop[i] / totP) + w.stability * (avgStab / 100) * (terr[i] / totT));
    return { player: i, territories: terr[i], share, income: income[i], population: pop[i], stability: avgStab, score };
  });
  return rows.sort((a, b) => b.score - a.score);
}

/** Grupo que conta para o domínio: a facção e, se permitido, seus aliados ativos. */
export function dominationGroup(game: Game, p: number): number[] {
  if (!game.state.settings.allianceVictory) return [p];
  return [p, ...alliesOf(game.state, p)].sort((a, b) => a - b);
}

export function dominationShareOf(game: Game, group: number[]): number {
  const s = game.state;
  let n = 0;
  for (const t of game.map.playable) if (group.includes(s.terr[t].owner)) n++;
  return n / game.map.playable.length;
}

function finish(game: Game, w: WinnerInfo): void {
  const s = game.state;
  s.winner = w;
  s.phase = 'ended';
  logEvent(game, 'victory', w.reason, w.players);
}

export function stepVictory(game: Game): void {
  const s = game.state;
  if (s.phase !== 'running' || s.winner) return;
  const goal = s.settings.dominationShare;
  const alive = s.players.map((p, i) => (p.eliminated ? -1 : i)).filter((i) => i >= 0);

  // eliminação: resta uma facção (ou um único bloco aliado, se permitido)
  if (alive.length <= 1 || (s.settings.allianceVictory && alive.every((p) => dominationGroup(game, alive[0]).includes(p)))) {
    const players = alive.length ? dominationGroup(game, alive[0]).filter((p) => alive.includes(p)) : [];
    finish(game, {
      mode: 'eliminacao',
      players,
      atS: s.timeS,
      reason: players.length > 1
        ? `Vitória por eliminação: ${players.map((p) => playerName(game, p)).join(' e ')} são as últimas facções de pé.`
        : players.length ? `Vitória por eliminação: ${playerName(game, players[0])} é a última facção de pé.` : 'Partida encerrada sem facções restantes.',
    });
    return;
  }

  // domínio
  let best: { group: number[]; share: number } | null = null;
  for (const p of alive) {
    const g = dominationGroup(game, p);
    const share = dominationShareOf(game, g);
    if (!best || share > best.share) best = { group: g, share };
  }
  if (best && best.share >= goal) {
    const key = best.group.join(',');
    if (!s.domination || s.domination.players.join(',') !== key) {
      s.domination = { players: best.group, sinceS: s.timeS };
      logEvent(
        game,
        'victory',
        `${best.group.map((p) => playerName(game, p)).join(' e ')} ${best.group.length > 1 ? 'atingiram' : 'atingiu'} ${Math.round(goal * 100)}% do mapa. Vitória se mantiver por ${RULES.victory.holdS} s.`,
        best.group,
      );
    } else if (s.timeS - s.domination.sinceS >= RULES.victory.holdS) {
      finish(game, {
        mode: 'dominio',
        players: best.group,
        atS: s.timeS,
        reason: `Vitória por domínio: ${best.group.map((p) => playerName(game, p)).join(' e ')} ${best.group.length > 1 ? 'mantiveram' : 'manteve'} ${Math.round(best.share * 100)}% dos territórios.`,
      });
      return;
    }
  } else if (s.domination) {
    logEvent(game, 'victory', `${s.domination.players.map((p) => playerName(game, p)).join(' e ')} ${s.domination.players.length > 1 ? 'caíram' : 'caiu'} abaixo da meta de domínio.`, s.domination.players);
    s.domination = null;
  }

  // tempo limite: pontuação
  const limit = s.settings.timeLimitMin * 60;
  if (limit > 0 && s.timeS >= limit) {
    const board = scoreboard(game);
    const top = board[0];
    finish(game, {
      mode: 'pontos',
      players: [top.player],
      atS: s.timeS,
      reason: `Tempo esgotado. Vitória por pontos: ${playerName(game, top.player)} com ${dec(top.score, 1)} pontos (${plural(top.territories, 'território', 'territórios')}).`,
    });
  }
}
