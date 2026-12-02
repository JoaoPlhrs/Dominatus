// Simulação de balanceamento sem interface: partidas só de bots.
// Uso: npm run sim -- [mapa] [partidas] [dificuldade] [bots]
// Ex.: npm run sim -- world 3 normal 9
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { presetForMap } from '../../src/game/config/rules';
import type { Difficulty } from '../../src/game/config/bots';
import { countOwned } from '../../src/game/engine/core';
import { createGame } from '../../src/game/engine/create';
import { stepGame } from '../../src/game/engine/step';
import { buildGameMap } from '../../src/game/map/graph';
import type { MapJSON } from '../../src/game/map/types';
import { scoreboard } from '../../src/game/systems/victory';

const [mapId = 'world', runsArg = '2', diffArg = 'normal', botsArg = ''] = process.argv.slice(2);
const json = JSON.parse(readFileSync(resolve('public/maps', `${mapId}.json`), 'utf8')) as MapJSON;
const map = buildGameMap(json);
const preset = presetForMap(map.playable.length);
const bots = botsArg ? Number(botsArg) : preset.bots + 1;

for (let run = 0; run < Number(runsArg); run++) {
  const t0 = performance.now();
  const game = createGame(map, {
    mapId, seed: 1000 + run * 7919, bots, difficulty: diffArg as Difficulty,
    dominationShare: map.victoryShare, timeLimitMin: preset.timeLimitMin, allianceVictory: false, humanName: '', humanStyle: 0,
  });
  const s = game.state;
  const marks: string[] = [];
  let nextMark = 60;
  let firstConquest = -1;
  let disputesStarted = 0;
  let lastEvent = 0;
  while (s.phase === 'running') {
    stepGame(game);
    for (const e of s.events) {
      if (e.id <= lastEvent) continue;
      if (e.kind === 'dispute_won' && firstConquest < 0) firstConquest = s.timeS;
      if (e.kind === 'dispute_start') disputesStarted++;
    }
    lastEvent = s.eventSeq;
    if (s.timeS >= nextMark) {
      const counts = s.players.map((_, i) => countOwned(game, i));
      const neutral = map.playable.filter((t) => s.terr[t].owner < 0).length;
      marks.push(`${String(nextMark / 60).padStart(2)}min neutros ${String(neutral).padStart(3)} | ${counts.map((c) => String(c).padStart(3)).join(' ')}`);
      nextMark += 60;
    }
    if (s.timeS > 60 * 60) break;
  }
  const ms = performance.now() - t0;
  console.log(`\n== ${map.name} | partida ${run + 1} | ${bots} bots ${diffArg} | ${(ms / 1000).toFixed(1)} s reais para ${(s.timeS / 60).toFixed(1)} min de jogo`);
  console.log(`perfis: ${s.players.map((p) => `${p.name}=${p.profile}`).join(', ')}`);
  console.log(marks.join('\n'));
  console.log(`primeira conquista: ${firstConquest.toFixed(0)} s | disputas: ${disputesStarted} | alianças ativas: ${s.alliances.length} | rotas: ${s.tradeRoutes.length}`);
  console.log(`vencedor: ${s.winner ? s.winner.reason : 'nenhum'}`);
  const board = scoreboard(game).slice(0, 5);
  for (const r of board) {
    const p = s.players[r.player];
    console.log(`  ${p.name.padEnd(22)} ${p.profile?.padEnd(11)} terr ${String(r.territories).padStart(3)} renda ${r.income.toFixed(1).padStart(6)} tesouro ${p.treasury.toFixed(0).padStart(6)} reserva ${p.reserve.toFixed(0).padStart(4)} construiu ${p.stats.built} ganhou ${p.stats.won} perdeu ${p.stats.lost}`);
  }
  const kinds = new Map<string, number>();
  for (const b of s.botLog) { const k = b.text.split(' ')[0]; kinds.set(k, (kinds.get(k) ?? 0) + 1); }
  console.log('últimas ações de bots (amostra):', [...kinds.entries()].map(([k, v]) => `${k}:${v}`).join(' '));
}
