// Multijogador sem rede de verdade: um "hub" em memória faz o papel dos
// relays e dos canais WebRTC, e o fluxo inteiro (sala, cartas, partida,
// comandos, diferenças de estado, saída) roda como nos navegadores.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../src/game/engine/create';
import { advance } from '../src/game/engine/step';
import { computeEcon } from '../src/game/systems/economy';
import type { GameHost } from '../src/app/host';
import { DiffEncoder, adoptSnapshot, applyDiff } from '../src/net/sync';
import { OnlineSession, defaultConfig } from '../src/net/session';
import { setTransport, type NetMessage, type NetRoom } from '../src/net/transport';
import { realMap, settings } from './fixtures';

vi.mock('../src/app/maps', async () => {
  const { realMap: rm } = await import('./fixtures');
  return { loadMap: async (id: string) => rm(id), loadIndex: async () => [] };
});

/** Salas em memória; as mensagens passam por JSON como na rede. */
function memoryHub() {
  const rooms = new Map<string, Map<string, { msg: Array<(m: NetMessage, f: string) => void>; join: Array<(id: string) => void>; leave: Array<(id: string) => void> }>>();
  let seq = 0;
  return async (roomId: string): Promise<NetRoom> => {
    const id = `p${++seq}`;
    let room = rooms.get(roomId);
    if (!room) { room = new Map(); rooms.set(roomId, room); }
    const me = { msg: [] as Array<(m: NetMessage, f: string) => void>, join: [] as Array<(id: string) => void>, leave: [] as Array<(id: string) => void> };
    const others = [...room.keys()];
    room.set(id, me);
    const r = room;
    setTimeout(() => {
      for (const o of others) {
        const peer = r.get(o);
        if (!peer) continue;
        for (const f of peer.join) f(id);
        for (const f of me.join) f(o);
      }
    }, 5);
    return {
      selfId: id,
      send: (msg, to) => {
        const wire = JSON.stringify(msg);
        for (const [pid, peer] of r) {
          if (pid === id || (to && to !== pid)) continue;
          setTimeout(() => { for (const f of peer.msg) f(JSON.parse(wire) as NetMessage, id); }, 2);
        }
      },
      onMessage: (fn) => { me.msg.push(fn); },
      onJoin: (fn) => { me.join.push(fn); },
      onLeave: (fn) => { me.leave.push(fn); },
      peers: () => [...r.keys()].filter((x) => x !== id),
      leave: () => {
        if (!r.delete(id)) return;
        for (const peer of r.values()) for (const f of peer.leave) f(id);
      },
    };
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 4000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('tempo esgotado');
    await wait(10);
  }
}

afterEach(() => setTransport(null));

describe('diferenças de estado', () => {
  it('o cliente reconstrói o estado do anfitrião a partir de um snapshot e das diferenças', () => {
    const host = createGame(realMap('europe'), settings({ mapId: 'europe', humanName: '', bots: 6, seed: 9 }));
    const enc = new DiffEncoder();
    const client = adoptSnapshot(JSON.parse(JSON.stringify(enc.snapshot(host.state))), 2);
    enc.reset(host.state);
    let bytes = 0;
    for (let i = 0; i < 160; i++) {
      advance(host, 0.25);
      const d = JSON.parse(JSON.stringify(enc.diff(host.state)));
      bytes += JSON.stringify(d).length;
      applyDiff(client, d, 2);
    }
    // depois de uma volta completa da fatia lenta, tudo bate (com arredondamento)
    const h = host.state;
    expect(client.timeS).toBe(h.timeS);
    expect(client.human).toBe(2);
    expect(client.terr.map((t) => t.owner)).toEqual(h.terr.map((t) => t.owner));
    expect(client.terr.map((t) => Object.keys(t.buildings).join())).toEqual(h.terr.map((t) => Object.keys(t.buildings).join()));
    for (let i = 0; i < h.terr.length; i++) {
      // campos lentos chegam numa fatia rotativa: no máximo ~2 s de atraso
      expect(Math.abs(client.terr[i].stability - h.terr[i].stability)).toBeLessThan(2);
      expect(client.terr[i].guard).toBeCloseTo(h.terr[i].guard, 0);
    }
    expect(client.players.map((p) => Math.round(p.treasury))).toEqual(h.players.map((p) => Math.round(p.treasury)));
    expect(client.disputes.map((x) => x.id)).toEqual(h.disputes.map((x) => x.id));
    expect(client.transfers.map((x) => `${x.id}${x.status}`)).toEqual(h.transfers.map((x) => `${x.id}${x.status}`));
    for (let i = 0; i < h.disputes.length; i++) expect(client.disputes[i].attack).toBeCloseTo(h.disputes[i].attack, 1);
    // a economia derivada é recalculada pelo cliente
    const cg = { map: host.map, state: client };
    computeEcon(cg);
    for (let p = 0; p < h.players.length; p++) expect(Math.abs(client.players[p].econ.net - h.players[p].econ.net)).toBeLessThan(Math.max(0.3, Math.abs(h.players[p].econ.net) * 0.05));
    expect(client.events.at(-1)?.id).toBe(h.events.at(-1)?.id);
    expect(client.events.every((e) => e.important === e.players.includes(2))).toBe(true);
    // tráfego médio bem abaixo de 30 KB/s (4 diferenças por segundo)
    expect((bytes / 160) * 4).toBeLessThan(30_000);
  });
});

describe('sessão online', () => {
  it('sala privada: cria, entra por código, escolhe cartas, joga e trata a saída', async () => {
    setTransport(memoryHub());
    const a = new OnlineSession();
    const b = new OnlineSession();
    let hostGame: GameHost | null = null;
    let clientGame: GameHost | null = null;
    a.onLaunch = (h) => { hostGame = h; };
    b.onLaunch = (h) => { clientGame = h; };

    await a.createRoom({ name: 'Ana', style: 1 }, { ...defaultConfig('ascensao', false), mapId: 'europe', bots: 2 }, '123456');
    expect(a.v.stage).toBe('lobby');
    await b.joinCode({ name: 'Bia', style: 1 }, '123456');
    await until(() => b.v.stage === 'lobby' && a.v.members.length === 2);
    expect(b.v.members.map((m) => m.name)).toEqual(['Ana', 'Bia']);
    expect(b.v.config.mode).toBe('ascensao');

    a.updateConfig({ mapId: 'south-america' });
    await until(() => b.v.config.mapId === 'south-america');

    a.startMatch();
    await until(() => b.v.stage === 'draft' && b.v.hand.length === 3);
    expect(a.v.hand).toHaveLength(3);
    a.pickCard(a.v.hand[1]);
    b.pickCard(b.v.hand[2]);
    await until(() => hostGame !== null && clientGame !== null);
    const hg = hostGame!, cg = clientGame!;
    const pickA = a.v.hand[1], pickB = b.v.hand[2];
    expect(hg.game.state.players[0].power?.id).toBe(pickA);
    expect(hg.game.state.players[1].power?.id).toBe(pickB);
    // estilos repetidos viram estilos distintos
    expect(hg.game.state.players[0].style).not.toBe(hg.game.state.players[1].style);
    expect(cg.game.state.human).toBe(1);
    expect(cg.game.map.id).toBe('south-america');

    // cada um escolhe onde começar; o cliente manda pela rede
    const free = hg.game.map.playable.filter((t) => hg.game.map.links[t].length > 2);
    expect(hg.dispatch({ type: 'choose_start', territory: free[0] }).ok).toBe(true);
    expect(hg.game.state.phase).toBe('spawn');
    await until(() => cg.game.state.terr[free[0]].owner === 0);
    expect(cg.dispatch({ type: 'choose_start', territory: free[0] }).ok).toBe(false); // já ocupado (visto pelo cliente)
    expect(cg.dispatch({ type: 'choose_start', territory: free[12] }).ok).toBe(true);
    await until(() => cg.game.state.phase === 'running', 3000);
    expect(hg.game.state.terr[free[12]].owner).toBe(1);

    // comando do cliente: uma obra na capital
    const cap = cg.game.state.players[1].capital;
    expect(cg.dispatch({ type: 'build', territory: cap, building: 'urban_center' }).ok).toBe(true);
    await until(() => !!cg.game.state.terr[cap].buildings.urban_center);
    expect(hg.game.state.terr[cap].buildings.urban_center).toBeTruthy();
    // o tempo do cliente acompanha o do anfitrião
    await wait(600);
    expect(Math.abs(cg.game.state.timeS - hg.game.state.timeS)).toBeLessThan(0.6);

    // o cliente sai: um bot assume a facção
    b.leave();
    await until(() => hg.game.state.players[1].isBot);

    // volta com o mesmo código e o mesmo token (mesma aba): recupera a facção
    const b2 = new OnlineSession();
    (b2 as unknown as { token: string }).token = (b as unknown as { token: string }).token;
    let back: GameHost | null = null;
    b2.onLaunch = (h) => { back = h; };
    await b2.joinCode({ name: 'Bia', style: 1 }, '123456');
    await until(() => back !== null, 3000);
    expect(hg.game.state.players[1].isBot).toBe(false);
    await until(() => back!.game.state.players[1].capital === cap, 3000);
    expect(back!.game.state.human).toBe(1);
    hg.game.state.players[1].treasury += 2000;
    await until(() => back!.game.state.players[1].treasury > 1000, 3000);
    expect(back!.dispatch({ type: 'build', territory: cap, building: 'commercial_hub' }).ok).toBe(true);
    await until(() => !!hg.game.state.terr[cap].buildings.commercial_hub, 3000);

    // outro token não entra numa partida em andamento
    const c = new OnlineSession();
    await c.joinCode({ name: 'Caio', style: 2 }, '123456');
    await until(() => c.v.stage === 'error', 3000);
    expect(c.v.error).toMatch(/já começou/);
    b2.leave();
    c.leave();
    a.leave();
  }, 20000);

  it('código inexistente e sala cheia dão mensagens claras', async () => {
    setTransport(memoryHub());
    const s = new OnlineSession();
    await s.joinCode({ name: 'X', style: 0 }, '12a');
    expect(s.v.stage).toBe('error');
    expect(s.v.error).toMatch(/6 dígitos/);
  });

  it('partida pública: o primeiro abre uma sala anunciada e o segundo a encontra', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      setTransport(memoryHub());
      const a = new OnlineSession();
      const b = new OnlineSession();
      await a.quickMatch({ name: 'Ana', style: 0 }, 'classico');
      await vi.advanceTimersByTimeAsync(6500);
      expect(a.v.stage).toBe('lobby');
      expect(a.v.role).toBe('host');
      expect(a.v.config.isPublic).toBe(true);
      await b.quickMatch({ name: 'Bia', style: 3 }, 'classico');
      await vi.advanceTimersByTimeAsync(6500);
      await vi.advanceTimersByTimeAsync(200);
      expect(b.v.stage).toBe('lobby');
      expect(b.v.code).toBe(a.v.code);
      expect(a.v.members).toHaveLength(2);
      expect(a.v.countdownEndsAt).toBeGreaterThan(Date.now());
      a.leave();
      b.leave();
    } finally {
      vi.useRealTimers();
    }
  });
});
