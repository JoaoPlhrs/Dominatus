import { describe, expect, it } from 'vitest';
import { POWERS, POWER_IDS, dealCards, type PowerId } from '../src/game/config/powers';
import { applyCommand } from '../src/game/engine/commands';
import { countOwned } from '../src/game/engine/core';
import { chooseStart, createGame, forceStart, takeOverByBot, waitingForStart } from '../src/game/engine/create';
import { advance } from '../src/game/engine/step';
import { frontSectors, previewDispute } from '../src/game/systems/disputes';
import { computeEcon } from '../src/game/systems/economy';
import { buildCost, reserveInfo, territoryIncome } from '../src/game/systems/formulas';
import { previewPower } from '../src/game/systems/powers';
import { controlledGame, realMap, settings, tinyMap } from './fixtures';

function withPower(id: PowerId | null, p = 0) {
  const g = controlledGame();
  g.state.players[p].power = id ? { id, readyAtS: 0, zones: [], innovation: 0, uses: 0 } : null;
  computeEcon(g);
  return g;
}

describe('cartas de potência', () => {
  it('há pelo menos 15 cartas, cada uma com nome, inspiração e mecânica', () => {
    expect(POWER_IDS.length).toBeGreaterThanOrEqual(15);
    const names = new Set<string>();
    for (const id of POWER_IDS) {
      const c = POWERS[id];
      expect(c.id).toBe(id);
      expect(c.name.length).toBeGreaterThan(3);
      expect(c.inspiration.length).toBeGreaterThan(10);
      expect(c.mechanic.text.length).toBeGreaterThan(10);
      expect(c.emblem).toHaveLength(7);
      for (const row of c.emblem) expect(row).toHaveLength(7);
      if (c.mechanic.kind === 'active') expect(c.mechanic.cooldownS).toBeGreaterThan(0);
      names.add(c.mechanic.name);
    }
    expect(names.size).toBe(POWER_IDS.length);
  });

  it('distribui três cartas distintas por assento, de forma determinística', () => {
    const a = dealCards(7, 4);
    expect(a).toEqual(dealCards(7, 4));
    for (const hand of a) {
      expect(hand).toHaveLength(3);
      expect(new Set(hand).size).toBe(3);
    }
    expect(dealCards(8, 4)).not.toEqual(a);
  });

  it('modificadores mudam renda, obras e reserva', () => {
    const base = withPower(null);
    const quartel = withPower('quartel');
    expect(reserveInfo(quartel, 0).cap).toBeCloseTo(reserveInfo(base, 0).cap * 1.3, 5);
    expect(territoryIncome(quartel, 0).total).toBeCloseTo(territoryIncome(base, 0).total * 0.88, 5);
    const mercado = withPower('mercado');
    expect(buildCost(mercado, 0, 'urban_center', 1)).toBeLessThan(buildCost(base, 0, 'urban_center', 1));
  });

  it('Zona Econômica Especial multiplica a renda do território escolhido', () => {
    const g = withPower('mercado');
    const before = territoryIncome(g, 0).total;
    g.state.timeS = 1;
    const r = applyCommand(g, 0, { type: 'power', target: 0 });
    expect(r.ok).toBe(true);
    expect(territoryIncome(g, 0).total).toBeCloseTo(before * 1.75, 5);
    // recarga
    expect(applyCommand(g, 0, { type: 'power', target: 0 }).ok).toBe(false);
  });

  it('Anexação toma um neutro vizinho pagando em tesouro', () => {
    const g = withPower('imperio');
    g.state.players[0].treasury = 5000;
    const pv = previewPower(g, 0, 1);
    expect(pv.ok).toBe(true);
    const before = g.state.players[0].treasury;
    expect(applyCommand(g, 0, { type: 'power', target: 1 }).ok).toBe(true);
    expect(g.state.terr[1].owner).toBe(0);
    expect(g.state.players[0].treasury).toBeCloseTo(before - pv.cost, 5);
    // não vizinho
    expect(previewPower(g, 0, 4).ok).toBe(false);
  });

  it('Mobilização Geral soma reserva e custa estabilidade', () => {
    const g = withPower('quartel');
    const r0 = g.state.players[0].reserve;
    const s0 = g.state.terr[0].stability;
    expect(applyCommand(g, 0, { type: 'power' }).ok).toBe(true);
    expect(g.state.players[0].reserve).toBeGreaterThan(r0);
    expect(g.state.terr[0].stability).toBeLessThan(s0);
  });

  it('Fechar Fronteiras atrasa e enfraquece quem ataca', () => {
    const g = withPower('fortaleza', 1);
    // humano avança até a fronteira do rival
    const s = g.state;
    for (const t of [1, 2]) { s.terr[t].owner = 0; }
    s.players[0].reserve = 200;
    s.players[0].treasury = 1000;
    const sec = frontSectors(g, 0, 3)[0];
    const before = previewDispute(g, 0, 3, sec.id, 100);
    expect(applyCommand(g, 1, { type: 'power' }).ok).toBe(true);
    const after = previewDispute(g, 0, 3, sec.id, 100);
    expect(after.prepS).toBeGreaterThan(before.prepS + 7);
    expect(after.attack).toBeLessThan(before.attack);
  });

  it('Sanções reduzem a renda da facção rival', () => {
    const g = withPower('hegemonia');
    const before = territoryIncome(g, 3).total;
    expect(applyCommand(g, 0, { type: 'power', target: 1 }).ok).toBe(true);
    expect(territoryIncome(g, 3).total).toBeCloseTo(before * 0.85, 5);
    advance(g, 50);
    expect(territoryIncome(g, 3).total).toBeGreaterThan(before * 0.9);
  });

  it('passivas: Federação refaz a reserva local; Fundo Soberano rende juros', () => {
    const fed = withPower('federacao');
    fed.state.terr[0].guard = 0;
    advance(fed, 20);
    expect(fed.state.terr[0].guard).toBeGreaterThan(2);
    const petro = withPower('petroestado');
    const plain = withPower(null);
    petro.state.players[0].treasury = plain.state.players[0].treasury = 2000;
    advance(petro, 10);
    advance(plain, 10);
    expect(petro.state.players[0].treasury).toBeGreaterThan(plain.state.players[0].treasury + 15);
  });

  it('cartas passivas não têm decreto', () => {
    const g = withPower('horda');
    expect(applyCommand(g, 0, { type: 'power' }).ok).toBe(false);
  });
});

describe('vários humanos', () => {
  const seats = [
    { name: 'Ana', style: 2, power: 'imperio' as PowerId },
    { name: 'Bia', style: 2, power: 'mercado' as PowerId },
    { name: 'Caio', style: 5, power: null },
  ];

  it('cria um humano por assento, com estilos distintos e cartas no modo Ascensão', () => {
    const g = createGame(realMap('europe'), settings({ mapId: 'europe', seats, mode: 'ascensao', bots: 3 }));
    const s = g.state;
    expect(s.players.slice(0, 3).map((p) => p.name)).toEqual(['Ana', 'Bia', 'Caio']);
    expect(s.players.slice(0, 3).every((p) => !p.isBot)).toBe(true);
    expect(new Set(s.players.map((p) => p.style)).size).toBe(s.players.length);
    expect(s.players[0].power?.id).toBe('imperio');
    expect(s.players[1].power?.id).toBe('mercado');
    expect(s.players[2].power).not.toBeNull();
    expect(s.players.slice(3).every((p) => p.isBot && p.power)).toBe(true);
    expect(s.phase).toBe('spawn');
  });

  it('a partida só começa quando todos escolhem; o tempo esgotado escolhe por quem falta', () => {
    const g = createGame(realMap('europe'), settings({ mapId: 'europe', seats, bots: 2 }));
    const free = g.map.playable.filter((t) => g.map.links[t].length > 1);
    expect(chooseStart(g, 0, free[0]).ok).toBe(true);
    expect(chooseStart(g, 0, free[1]).ok).toBe(false);
    expect(g.state.phase).toBe('spawn');
    expect(waitingForStart(g)).toEqual([1, 2]);
    expect(chooseStart(g, 1, free[0]).ok).toBe(false); // ocupado
    expect(chooseStart(g, 1, free[5]).ok).toBe(true);
    forceStart(g);
    expect(g.state.phase).toBe('running');
    expect(g.state.players.every((p) => p.capital >= 0)).toBe(true);
    expect(g.state.players[0].power).toBeNull(); // modo clássico
  });

  it('quem sai vira bot e a partida segue', () => {
    const g = createGame(tinyMap(), settings({ seats: seats.slice(0, 2), bots: 0 }));
    expect(g.state.players).toHaveLength(2);
    expect(chooseStart(g, 0, 0).ok).toBe(true);
    takeOverByBot(g, 1);
    expect(g.state.phase).toBe('running');
    expect(g.state.players[1].isBot).toBe(true);
    advance(g, 40);
    expect(countOwned(g, 1)).toBeGreaterThan(0);
  });

  it('uma partida de Ascensão com bots roda sem erros e os bots usam decretos', () => {
    const g = createGame(realMap('europe'), settings({ mapId: 'europe', humanName: '', mode: 'ascensao', bots: 8, seed: 3 }));
    advance(g, 300);
    const uses = g.state.players.reduce((n, p) => n + (p.power?.uses ?? 0), 0);
    expect(uses).toBeGreaterThan(0);
    for (const p of g.state.players) {
      expect(Number.isFinite(p.treasury)).toBe(true);
      expect(Number.isFinite(p.reserve)).toBe(true);
    }
  });
});
