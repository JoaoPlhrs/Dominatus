import { describe, expect, it } from 'vitest';
import { RULES } from '../src/game/config/rules';
import { applyCommand } from '../src/game/engine/commands';
import { countOwned, relation } from '../src/game/engine/core';
import { createGame } from '../src/game/engine/create';
import { advance, stepGame } from '../src/game/engine/step';
import { otherSide } from '../src/game/map/graph';
import { previewBuild } from '../src/game/systems/construction';
import { frontSectors, previewDispute, sectorUsable } from '../src/game/systems/disputes';
import { computeEcon } from '../src/game/systems/economy';
import { adminCost, territoryIncome } from '../src/game/systems/formulas';
import { conquer } from '../src/game/systems/territory';
import { scoreboard } from '../src/game/systems/victory';
import type { Game } from '../src/game/engine/core';
import { controlledGame, realMap, settings, tinyMap } from './fixtures';

function until(g: Game, cond: () => boolean, maxS: number): void {
  for (let i = 0; i < maxS / RULES.tick.dt && !cond(); i++) stepGame(g);
}

describe('economia', () => {
  it('o tesouro cresce pela renda líquida', () => {
    const g = controlledGame();
    computeEcon(g);
    const net = g.state.players[0].econ.net;
    expect(net).toBeGreaterThan(0);
    const before = g.state.players[0].treasury;
    advance(g, 10);
    expect(g.state.players[0].treasury).toBeGreaterThan(before + net * 8);
  });

  it('renda sobe com estabilidade e o custo administrativo cresce mais que linearmente', () => {
    const g = controlledGame();
    const st = g.state.terr[0];
    st.stability = 30;
    const low = territoryIncome(g, 0).total;
    st.stability = 90;
    const high = territoryIncome(g, 0).total;
    expect(high).toBeGreaterThan(low);
    expect(adminCost(3)).toBe(0);
    expect(adminCost(40) / adminCost(20)).toBeGreaterThan(2);
  });

  it('a reserva se regenera e não passa do limite', () => {
    const g = controlledGame();
    g.state.players[0].reserve = 0;
    advance(g, 30);
    const r = g.state.players[0].reserve;
    expect(r).toBeGreaterThan(5);
    advance(g, 2000);
    const pl = g.state.players[0];
    expect(pl.reserve + g.state.terr[0].guard).toBeLessThanOrEqual(pl.econ.reserveCap + 1e-6);
  });
});

describe('adjacência', () => {
  it('ligações do mapa são simétricas e setores pertencem às duas pontas', () => {
    const map = realMap('europe');
    for (const t of map.playable) {
      for (const l of map.links[t]) {
        expect(map.links[l.to].some((x) => x.to === t)).toBe(true);
        for (const sec of l.sectors) expect([sec.a, sec.b].sort()).toEqual([t, l.to].sort());
      }
    }
  });

  it('só setores com o outro lado próprio são válidos; travessia exige base naval', () => {
    const g = controlledGame(2, 0);
    const s = g.state;
    expect(frontSectors(g, 0, 3).map((x) => x.id)).toEqual(['s3']);
    expect(frontSectors(g, 0, 5)).toEqual([]);
    s.terr[3].owner = 0;
    const sea = g.map.sectorById.get('m1')!;
    expect(sectorUsable(g, 0, sea, 4)).toMatch(/base naval/);
    s.terr[3].buildings.naval_base = { level: 1, work: null };
    expect(sectorUsable(g, 0, sea, 4)).toBe('');
    expect(otherSide(sea, 4)).toBe(3);
  });
});

describe('construção', () => {
  it('mostra custo e efeito antes, desconta, conclui no tempo e respeita limites', () => {
    const g = controlledGame();
    const s = g.state;
    const pv = previewBuild(g, 0, 0, 'urban_center');
    expect(pv.ok).toBe(true);
    expect(pv.cost).toBeGreaterThan(0);
    expect(pv.effect).toMatch(/Capacidade/);
    const before = s.players[0].treasury;
    expect(applyCommand(g, 0, { type: 'build', territory: 0, building: 'urban_center' }).ok).toBe(true);
    expect(s.players[0].treasury).toBeCloseTo(before - pv.cost, 5);
    const capBefore = s.terr[0].popCap;
    advance(g, pv.timeS + 0.5);
    expect(s.terr[0].buildings.urban_center?.level).toBe(1);
    advance(g, 1);
    expect(s.terr[0].popCap).toBeGreaterThan(capBefore);
    // base naval só no litoral
    expect(previewBuild(g, 0, 0, 'naval_base').reason).toMatch(/costeiro/);
    // não constrói em território alheio
    expect(previewBuild(g, 0, 3, 'city_defense').ok).toBe(false);
  });

  it('cancelar devolve parte do custo', () => {
    const g = controlledGame();
    const s = g.state;
    const pv = previewBuild(g, 0, 0, 'city_defense');
    const before = s.players[0].treasury;
    applyCommand(g, 0, { type: 'build', territory: 0, building: 'city_defense' });
    expect(applyCommand(g, 0, { type: 'cancel_build', territory: 0, building: 'city_defense' }).ok).toBe(true);
    expect(s.players[0].treasury).toBeCloseTo(before - pv.cost * (1 - 0.8), 5);
    expect(s.terr[0].buildings.city_defense).toBeUndefined();
  });

  it('limite de três tipos por território', () => {
    const g = controlledGame();
    const s = g.state;
    s.players[0].treasury = 99999;
    for (const b of ['urban_center', 'land_base', 'city_defense'] as const) {
      expect(applyCommand(g, 0, { type: 'build', territory: 0, building: b }).ok).toBe(true);
    }
    const r = applyCommand(g, 0, { type: 'build', territory: 0, building: 'commercial_hub' });
    expect(r.ok).toBe(false);
  });
});

describe('disputas', () => {
  it('prepara, fica ativa, progride e troca o dono quando a força é maior', () => {
    const g = controlledGame(0, 3);
    const s = g.state;
    s.players[0].reserve = 120;
    const pv = previewDispute(g, 0, 1, 's1', 60);
    expect(pv.ok).toBe(true);
    expect(pv.risk).toBe('baixo');
    expect(pv.prepS).toBeGreaterThanOrEqual(RULES.mobility.minPrepS);
    const r = applyCommand(g, 0, { type: 'dispute', target: 1, sectorId: 's1', commit: 60 });
    expect(r.ok).toBe(true);
    const d = s.disputes[0];
    expect(d.status).toBe('preparing');
    expect(s.players[0].reserve).toBeCloseTo(60, 5);
    advance(g, pv.prepS + 0.2);
    expect(d.status).toBe('active');
    const a0 = d.attack, d0 = d.defense;
    advance(g, 1);
    expect(d.attack).toBeLessThan(a0);
    expect(d.defense).toBeLessThan(d0);
    until(g, () => d.status !== 'active', 30);
    expect(d.status).toBe('attacker_won');
    expect(s.terr[1].owner).toBe(0);
    expect(s.terr[1].stability).toBeLessThanOrEqual(RULES.stability.afterConquest + 1);
    expect(s.events.some((e) => e.kind === 'dispute_won' && e.text.includes('Terra 1'))).toBe(true);
  });

  it('força insuficiente perde e deixa recarga no alvo', () => {
    const g = controlledGame(2, 3);
    const s = g.state;
    s.terr[3].guard = 120;
    const r = applyCommand(g, 0, { type: 'dispute', target: 3, sectorId: 's3', commit: 20 });
    expect(r.ok).toBe(true);
    const d = s.disputes[0];
    until(g, () => d.status === 'defender_won' || d.status === 'attacker_won', 40);
    expect(d.status).toBe('defender_won');
    expect(s.terr[3].owner).toBe(1);
    expect(s.players[0].failCooldown[3]).toBeGreaterThan(s.timeS);
    expect(previewDispute(g, 0, 3, 's3', 20).reason).toMatch(/Recarga/);
  });

  it('o defensor recebe aviso e pode responder com reserva', () => {
    const g = controlledGame(2, 3);
    const s = g.state;
    s.players[1].reserve = 200;
    s.players[0].reserve = 200;
    applyCommand(g, 0, { type: 'dispute', target: 3, sectorId: 's3', commit: 90 });
    const d = s.disputes[0];
    expect(s.events.some((e) => e.kind === 'dispute_start' && e.players.includes(1))).toBe(true);
    const res = applyCommand(g, 1, { type: 'respond', disputeId: d.id, amount: 150 });
    expect(res.ok).toBe(true);
    advance(g, 60);
    expect(d.status).toBe('defender_won');
  });

  it('terreno difícil aumenta a resistência', () => {
    const g = controlledGame(1, 3);
    const hard = previewDispute(g, 0, 5, 's4', 40);
    const easy = previewDispute(g, 0, 5, 's5', 40);
    expect(hard.defense).toBeGreaterThan(easy.defense);
    expect(hard.modifiers.some((m) => m.label.startsWith('Terreno difícil'))).toBe(true);
  });

  it('a perda do último território elimina a facção', () => {
    const g = controlledGame(0, 3);
    conquer(g, 3, 0, null);
    expect(g.state.players[1].eliminated).toBe(true);
    expect(g.state.events.some((e) => e.kind === 'eliminated')).toBe(true);
  });

  it('a capital conquistada muda de lugar e as construções perdem um nível', () => {
    const g = controlledGame(0, 3);
    const s = g.state;
    s.terr[2].owner = 1;
    s.terr[3].buildings.commercial_hub = { level: 2, work: null };
    s.terr[3].buildings.city_defense = { level: 1, work: null };
    conquer(g, 3, 0, null);
    expect(s.terr[3].buildings.commercial_hub?.level).toBe(1);
    expect(s.terr[3].buildings.city_defense).toBeUndefined();
    expect(s.players[1].capital).toBe(2);
    expect(s.terr[2].capital).toBe(true);
  });
});

describe('alianças', () => {
  it('proposta aceita cria aliança; aliados não podem disputar entre si', () => {
    const g = controlledGame(2, 3);
    const s = g.state;
    const r = applyCommand(g, 0, { type: 'propose', to: 1, kind: 'alliance' });
    expect(r.ok).toBe(true);
    expect(applyCommand(g, 1, { type: 'answer', proposalId: r.ok ? r.id! : '', accept: true }).ok).toBe(true);
    expect(relation(s, 0, 1)).toBe('ally');
    expect(previewDispute(g, 0, 3, 's3', 30).reason).toMatch(/aliado/);
  });

  it('encerrar abre janela de saída, cobra reputação e depois libera', () => {
    const g = controlledGame(2, 3);
    const s = g.state;
    const r = applyCommand(g, 0, { type: 'propose', to: 1, kind: 'alliance' });
    applyCommand(g, 1, { type: 'answer', proposalId: r.ok ? r.id! : '', accept: true });
    const al = s.alliances[0];
    applyCommand(g, 0, { type: 'end_alliance', allianceId: al.id });
    expect(relation(s, 0, 1)).toBe('leaving');
    expect(s.players[0].reputation).toBe(RULES.diplomacy.breakReputation);
    expect(previewDispute(g, 0, 3, 's3', 30).ok).toBe(false);
    advance(g, RULES.diplomacy.exitWindowS + 1.5);
    expect(relation(s, 0, 1)).toBe('neutral');
    // não pode se aliar de novo durante a recarga
    expect(applyCommand(g, 0, { type: 'propose', to: 1, kind: 'alliance' }).ok).toBe(false);
  });

  it('transferência de tesouro entre aliados respeita o limite', () => {
    const g = controlledGame(2, 3);
    const s = g.state;
    const r = applyCommand(g, 0, { type: 'propose', to: 1, kind: 'alliance' });
    applyCommand(g, 1, { type: 'answer', proposalId: r.ok ? r.id! : '', accept: true });
    s.players[0].treasury = 1000;
    expect(applyCommand(g, 0, { type: 'ally_funds', to: 1, amount: 500 }).ok).toBe(false);
    const before = s.players[1].treasury;
    expect(applyCommand(g, 0, { type: 'ally_funds', to: 1, amount: 250 }).ok).toBe(true);
    expect(applyCommand(g, 0, { type: 'ally_funds', to: 1, amount: 10 }).ok).toBe(false);
    advance(g, 20);
    expect(s.players[1].treasury).toBeGreaterThan(before + 240);
  });

  it('proposta sem resposta expira', () => {
    const g = controlledGame(2, 3);
    applyCommand(g, 0, { type: 'propose', to: 1, kind: 'nap', durationS: 120 });
    expect(g.state.proposals.length).toBe(1);
    advance(g, RULES.diplomacy.proposalTtlS + 1.5);
    expect(g.state.proposals.length).toBe(0);
  });
});

describe('vitória', () => {
  it('domínio mantido pelo tempo exigido vence', () => {
    const g = controlledGame(0, 3);
    const s = g.state;
    s.settings.dominationShare = 0.6;
    for (const t of [1, 2, 5]) { s.terr[t].owner = 0; }
    advance(g, 1.1);
    expect(s.domination?.players).toEqual([0]);
    advance(g, RULES.victory.holdS + 1);
    expect(s.phase).toBe('ended');
    expect(s.winner?.mode).toBe('dominio');
    expect(s.winner?.players).toEqual([0]);
  });

  it('tempo esgotado decide por pontos', () => {
    const g = controlledGame(0, 3);
    const s = g.state;
    s.settings.timeLimitMin = 1;
    s.terr[1].owner = 0;
    advance(g, 61);
    expect(s.winner?.mode).toBe('pontos');
    expect(s.winner?.players).toEqual([0]);
    expect(scoreboard(g)[0].player).toBe(0);
  });

  it('eliminação de todos os rivais encerra a partida', () => {
    const g = controlledGame(2, 3);
    conquer(g, 3, 0, null);
    stepGame(g);
    advance(g, 1);
    expect(g.state.winner?.mode).toBe('eliminacao');
  });
});

describe('partida com bots', () => {
  it('bots se posicionam espaçados, expandem e constroem', () => {
    const map = realMap('south-america');
    const g = createGame(map, settings({ mapId: 'south-america', humanName: '', bots: 4, seed: 7 }));
    expect(g.state.phase).toBe('running');
    const caps = g.state.players.map((p) => p.capital);
    expect(new Set(caps).size).toBe(4);
    advance(g, 180);
    for (let p = 0; p < 4; p++) expect(countOwned(g, p)).toBeGreaterThan(1);
    expect(g.state.players.some((p) => p.stats.built > 0)).toBe(true);
    expect(g.state.botLog.length).toBeGreaterThan(5);
  });

  it('é determinística dada a semente', () => {
    const map = realMap('archipelago');
    const run = () => {
      const g = createGame(map, settings({ mapId: 'archipelago', humanName: '', bots: 4, seed: 99 }));
      advance(g, 120);
      return JSON.stringify(g.state.terr.map((t) => [t.owner, Math.round(t.pop * 1000)]));
    };
    expect(run()).toEqual(run());
  });
});

it('o mapa de teste carrega', () => {
  expect(tinyMap().playable.length).toBe(6);
});
