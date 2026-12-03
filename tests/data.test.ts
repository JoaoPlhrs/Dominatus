// Integridade dos mapas gerados e validação de comandos vindos de fora
// (o mesmo caminho que um servidor usaria para mensagens de clientes).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RULES } from '../src/game/config/rules';
import { TERRAIN } from '../src/game/config/terrain';
import { applyCommand, type Command } from '../src/game/engine/commands';
import { relation } from '../src/game/engine/core';
import { advance } from '../src/game/engine/step';
import type { MapIndexEntry } from '../src/game/map/types';
import { previewDispute } from '../src/game/systems/disputes';
import { controlledGame, realMap } from './fixtures';

const index = JSON.parse(readFileSync(resolve('public/maps/index.json'), 'utf8')) as MapIndexEntry[];

describe('mapas gerados', () => {
  it('o índice lista os treze mapas, com os mapas-múndi primeiro e três fictícios', () => {
    expect(index.map((m) => m.id)).toEqual([
      'world', 'world-xl', 'europe', 'south-america', 'north-america', 'asia', 'africa', 'oceania',
      'middle-east', 'southeast-asia', 'archipelago', 'inner-sea', 'pangaea',
    ]);
    expect(index.filter((m) => m.kind === 'fictional').map((m) => m.id)).toEqual(['archipelago', 'inner-sea', 'pangaea']);
    const xl = index.find((m) => m.id === 'world-xl')!;
    expect(xl.big).toBe(true);
    expect(xl.territories).toBeGreaterThan(1500);
  });

  for (const entry of index) {
    it(`${entry.name}: coerente com o índice, ligações simétricas e grafo conexo`, () => {
      const map = realMap(entry.id);
      expect(map.playable.length).toBe(entry.territories);
      expect(map.victoryShare).toBe(entry.victoryShare);
      expect(map.victoryShare).toBeGreaterThanOrEqual(map.playable.length > 1000 ? 0.25 : 0.35);
      expect(map.victoryShare).toBeLessThanOrEqual(0.8);
      for (const t of map.playable) {
        const info = map.territories[t];
        expect(info.name.length).toBeGreaterThan(1);
        expect(info.popM).toBeGreaterThan(0);
        expect(map.links[t].length).toBeGreaterThan(0);
        for (const l of map.links[t]) {
          expect(map.links[l.to].some((b) => b.to === t)).toBe(true);
          for (const sec of l.sectors) expect(TERRAIN[sec.terrain]).toBeDefined();
        }
      }
      // de qualquer território dá para chegar a todos os outros
      const seen = new Set([map.playable[0]]);
      const queue = [map.playable[0]];
      while (queue.length) {
        const t = queue.pop()!;
        for (const l of map.links[t]) if (!seen.has(l.to)) { seen.add(l.to); queue.push(l.to); }
      }
      expect(seen.size).toBe(map.playable.length);
    });
  }
});

describe('validação de comandos', () => {
  it('recusa comandos malformados ou fora das regras sem mudar o estado', () => {
    const g = controlledGame();
    const s = g.state;
    const before = JSON.stringify(s);
    const bad: unknown[] = [
      { type: 'build', territory: 999, building: 'urban_center' },
      { type: 'build', territory: 0, building: 'castelo' },
      { type: 'build', territory: 3, building: 'urban_center' }, // território do rival
      { type: 'build', territory: -1, building: 'land_base' },
      { type: 'dispute', target: 1, sectorId: 'nao-existe', commit: 10 },
      { type: 'dispute', target: 0, sectorId: 'x', commit: 10 }, // o próprio território
      { type: 'transfer', kind: 'ouro', to: 0, amount: 10 },
      { type: 'buy_reserve', amount: -50 },
      { type: 'buy_reserve', amount: Number.NaN },
      { type: 'propose', to: 0, kind: 'alliance' }, // consigo mesmo
      { type: 'answer', proposalId: 'p-inexistente', accept: true },
      { type: 'trade_remove', routeId: 'r-inexistente' },
      { type: 'nao-existe' },
    ];
    for (const cmd of bad) {
      const r = applyCommand(g, 0, cmd as Command);
      expect(r.ok, JSON.stringify(cmd)).toBe(false);
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(3);
    }
    expect(JSON.stringify(s)).toBe(before);
  });

  it('não aceita comandos de facção inexistente nem depois do fim', () => {
    const g = controlledGame();
    expect(applyCommand(g, 7, { type: 'buy_reserve', amount: 5 }).ok).toBe(false);
    g.state.phase = 'ended';
    expect(applyCommand(g, 0, { type: 'buy_reserve', amount: 5 }).ok).toBe(false);
  });
});

describe('rotas, transferências e tratados', () => {
  it('rota comercial entre entrepostos próprios rende, não se repete e só o dono encerra', () => {
    const g = controlledGame(0, 3);
    const s = g.state;
    // o humano ganha T1 com um centro comercial (entreposto e vaga extra)
    s.terr[1].owner = 0;
    s.terr[1].buildings.commercial_hub = { level: 1, work: null };
    // destino de rival não aliado é recusado
    expect(applyCommand(g, 0, { type: 'trade_create', a: 0, b: 3 }).ok).toBe(false);
    const r = applyCommand(g, 0, { type: 'trade_create', a: 0, b: 1 });
    expect(r.ok).toBe(true);
    expect(s.tradeRoutes.length).toBe(1);
    expect(s.tradeRoutes[0].value).toBeGreaterThan(0);
    // a mesma rota não pode ser aberta duas vezes
    expect(applyCommand(g, 0, { type: 'trade_create', a: 1, b: 0 }).ok).toBe(false);
    advance(g, 1.1);
    expect(s.players[0].econ.trade).toBeGreaterThan(0);
    expect(applyCommand(g, 1, { type: 'trade_remove', routeId: s.tradeRoutes[0].id }).ok).toBe(false); // não é dele
    expect(applyCommand(g, 0, { type: 'trade_remove', routeId: s.tradeRoutes[0].id }).ok).toBe(true);
    expect(s.tradeRoutes.length).toBe(0);
  });

  it('reserva enviada viaja pelo caminho, custa tesouro e chega ao destino', () => {
    const g = controlledGame(0, 3);
    const s = g.state;
    s.terr[1].owner = 0;
    s.terr[1].guard = 0;
    const pl = s.players[0];
    const reserve0 = pl.reserve;
    const treasury0 = pl.treasury;
    expect(applyCommand(g, 0, { type: 'transfer', kind: 'reserve', to: 1, amount: 10 }).ok).toBe(true);
    expect(pl.reserve).toBeCloseTo(reserve0 - 10, 5);
    expect(pl.treasury).toBeLessThan(treasury0);
    const tr = s.transfers[s.transfers.length - 1];
    expect(tr.arriveS).toBeGreaterThan(s.timeS);
    expect(s.terr[1].guard).toBe(0);
    advance(g, tr.arriveS - s.timeS + 0.3);
    expect(s.terr[1].guard).toBeGreaterThanOrEqual(10);
    // não dá para enviar para território alheio
    expect(applyCommand(g, 0, { type: 'transfer', kind: 'reserve', to: 3, amount: 5 }).ok).toBe(false);
  });

  it('não agressão aceita impede disputas entre as duas facções até expirar', () => {
    const g = controlledGame(2, 3);
    const s = g.state;
    const r = applyCommand(g, 0, { type: 'propose', to: 1, kind: 'nap', durationS: RULES.diplomacy.napDurationsS[0] });
    expect(r.ok).toBe(true);
    expect(applyCommand(g, 1, { type: 'answer', proposalId: r.ok ? r.id! : '', accept: true }).ok).toBe(true);
    expect(relation(s, 0, 1)).toBe('nap');
    expect(previewDispute(g, 0, 3, 's3', 30).ok).toBe(false);
    advance(g, RULES.diplomacy.napDurationsS[0] + 1.5);
    expect(relation(s, 0, 1)).toBe('neutral');
    expect(previewDispute(g, 0, 3, 's3', 30).ok).toBe(true);
  });
});
