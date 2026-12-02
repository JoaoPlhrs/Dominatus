// Mapa pequeno e partidas controladas para os testes.
//
//          T5 (serra/planície)
//           |
//   T0 — T1 — T2 — T3 ~~travessia~~ T4 (ilha)
//
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Game } from '../src/game/engine/core';
import { chooseStart, createGame } from '../src/game/engine/create';
import { buildGameMap, type GameMap } from '../src/game/map/graph';
import type { MapJSON, MapTerritoryJSON } from '../src/game/map/types';
import type { MatchSettings } from '../src/game/state/types';

function terr(i: number, x: number, y: number, coastal = false, popM = 4): MapTerritoryJSON {
  return {
    id: `T${i}`, name: `Terra ${i}`, country: 'Teste', iso: 'TST', continent: 'Teste', playable: true,
    area: 10000, popM, gdppc: 10000, income: 3, coastal, label: [x, y, 30], bbox: [x - 50, y - 50, x + 50, y + 50],
    rings: [[x - 50, y - 50, x + 50, y - 50, x + 50, y + 50, x - 50, y + 50]],
  };
}

export function tinyMapJSON(): MapJSON {
  return {
    id: 'tiny', name: 'Mapa de teste', blurb: '', source: 'teste', width: 1000, height: 500, victoryShare: 0.6, outline: [],
    territories: [terr(0, 100, 250), terr(1, 300, 250), terr(2, 500, 250), terr(3, 700, 250, true), terr(4, 900, 250, true, 1), terr(5, 300, 100)],
    borders: [
      { a: 0, b: 1, km: 200, sectors: [{ id: 's1', km: 200, terrain: 'planicie', pts: [200, 200, 200, 300] }] },
      { a: 1, b: 2, km: 200, sectors: [{ id: 's2', km: 200, terrain: 'floresta', pts: [400, 200, 400, 300] }] },
      { a: 2, b: 3, km: 500, sectors: [{ id: 's3', km: 500, terrain: 'planicie', pts: [600, 200, 600, 300] }] },
      {
        a: 1, b: 5, km: 300,
        sectors: [
          { id: 's4', km: 150, terrain: 'montanha', pts: [250, 175, 300, 175] },
          { id: 's5', km: 150, terrain: 'planicie', pts: [300, 175, 350, 175] },
        ],
      },
    ],
    seaLinks: [{ a: 3, b: 4, km: 300, kind: 'travessia', pts: [750, 250, 850, 250] }],
    countries: [{ iso: 'TST', name: 'Teste', label: [500, 250, 100], territories: [0, 1, 2, 3, 4, 5] }],
  };
}

export function tinyMap(): GameMap {
  return buildGameMap(tinyMapJSON());
}

export function realMap(id: string): GameMap {
  return buildGameMap(JSON.parse(readFileSync(resolve('public/maps', `${id}.json`), 'utf8')) as MapJSON);
}

export function settings(over: Partial<MatchSettings> = {}): MatchSettings {
  return {
    mapId: 'tiny', seed: 42, bots: 1, difficulty: 'normal', dominationShare: 0.6, timeLimitMin: 0,
    allianceVictory: false, humanName: 'Humano', humanStyle: 0, ...over,
  };
}

/**
 * Partida com o humano (0) em `start` e uma segunda facção (1) controlada
 * pelo teste (sem decisões automáticas) em `rival`.
 */
export function controlledGame(start = 0, rival = 3, map: GameMap = tinyMap()): Game {
  const game = createGame(map, settings());
  const s = game.state;
  // posiciona o rival antes de o humano escolher, e desliga o bot
  const r = s.players[1];
  r.isBot = false;
  const st = s.terr[rival];
  st.owner = 1; st.capital = true; st.guard = 30; st.stability = 82;
  r.capital = rival;
  const res = chooseStart(game, 0, start);
  if (!res.ok) throw new Error(res.reason);
  return game;
}
