// Deslocamento abstrato de recursos: caminhos por terra, mar e ar, pontos de
// mobilização e transferências com marcador animado.
import { BUILDINGS, effectAt } from '../config/buildings';
import { RULES } from '../config/rules';
import { TERRAIN } from '../config/terrain';
import { clamp, fail, fmt, isAlly, logEvent, nextId, ok, playerName, territoryName, type Game, type Result } from '../engine/core';
import { linkBetween, type Sector } from '../map/graph';
import type { TransferKind, TransferState } from '../state/types';
import { guardCap, level } from './formulas';
import { mod } from './powers';

/** Fila de prioridade mínima (heap binário) para o Dijkstra. */
class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size(): number { return this.k.length; }
  push(key: number, val: number): void {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (v[p] <= val) break;
      k[i] = k[p]; v[i] = v[p];
      i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop(): [number, number] {
    const k = this.k, v = this.v;
    const topK = k[0], topV = v[0];
    const lastK = k.pop()!, lastV = v.pop()!;
    const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && v[r] < v[l] ? r : l;
        if (v[c] >= lastV) break;
        k[i] = k[c]; v[i] = v[c];
        i = c;
      }
      k[i] = lastK; v[i] = lastV;
    }
    return [topK, topV];
  }
}

export interface TravelPlan {
  seconds: number;
  via: number[];
  path: number[];
  mode: 'land' | 'sea' | 'air' | 'mixed';
  airBase: number;
}

/** Territórios por onde a facção pode circular: próprios e de aliados. */
export function passableFor(game: Game, p: number): (t: number) => boolean {
  const s = game.state;
  return (t: number) => {
    const o = s.terr[t].owner;
    return o === p || (o >= 0 && isAlly(s, p, o));
  };
}

export function mobilizationPoints(game: Game, p: number): number[] {
  const s = game.state;
  const out: number[] = [];
  for (const t of game.map.playable) {
    const st = s.terr[t];
    if (st.owner !== p) continue;
    if (st.capital || level(st, 'land_base') > 0 || level(st, 'naval_base') > 0 || level(st, 'air_base') > 0) out.push(t);
  }
  return out;
}

function seaSpeedFrom(game: Game, t: number, p: number): number {
  const st = game.state.terr[t];
  return game.map.landUnitsPerS * RULES.mobility.seaSpeed * (1 + effectAt(BUILDINGS.naval_base.effects.seaSpeed, level(st, 'naval_base'))) * mod(game, p, 'seaSpeed');
}

function bestTravelFactor(sectors: Sector[]): number {
  let f = Infinity;
  for (const s of sectors) f = Math.min(f, TERRAIN[s.terrain].travel);
  return f === Infinity ? 1 : f;
}

export function airRange(game: Game, t: number): number {
  const lv = level(game.state.terr[t], 'air_base');
  return effectAt(BUILDINGS.air_base.effects.airRange, lv) * game.map.width;
}

export function airReady(game: Game, p: number, t: number): boolean {
  const until = game.state.players[p].airCooldown[t] ?? 0;
  return game.state.timeS >= until;
}

/**
 * Menor tempo de deslocamento de qualquer origem até o destino.
 * `extraPassable` permite incluir o destino final (ex.: território aliado).
 */
export function planTravel(
  game: Game,
  p: number,
  sources: number[],
  dest: number,
  opts: { allowAir?: boolean; extraPassable?: number[] } = {},
): TravelPlan | null {
  const map = game.map;
  const s = game.state;
  const passable = passableFor(game, p);
  const extra = new Set(opts.extraPassable ?? []);
  const canUse = (t: number) => passable(t) || extra.has(t);
  const n = map.territories.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const prevKind = new Uint8Array(n); // 0 terra, 1 mar, 2 ar
  const done = new Uint8Array(n);
  const srcs = sources.filter((t) => canUse(t));
  if (!srcs.length) return null;
  for (const t of srcs) dist[t] = 0;
  const land = map.landUnitsPerS * mod(game, p, 'landSpeed');
  const air = map.landUnitsPerS * (RULES.mobility.airSpeed / RULES.mobility.landSpeed) * mod(game, p, 'airSpeed');
  const heap = new MinHeap();
  for (const t of srcs) heap.push(t, 0);
  while (heap.size) {
    const [u, du] = heap.pop();
    if (done[u] || du > dist[u]) continue;
    if (u === dest) break;
    done[u] = 1;
    // territórios que não são próprios/aliados só podem ser o destino
    if (!canUse(u)) continue;
    for (const l of map.links[u]) {
      const v = l.to;
      if (done[v] || !canUse(v)) continue;
      let cost: number;
      let kind = 0;
      if (l.sea) {
        const sec = l.sectors[0];
        if (sec.kind === 'travessia') {
          const ust = s.terr[u];
          if (level(ust, 'naval_base') <= 0) continue;
        }
        cost = (l.dist / seaSpeedFrom(game, u, p)) * TERRAIN[sec.terrain].travel;
        kind = 1;
      } else {
        cost = (l.dist / land) * bestTravelFactor(l.sectors);
      }
      if (du + cost < dist[v]) { dist[v] = du + cost; prev[v] = u; prevKind[v] = kind; heap.push(v, dist[v]); }
    }
    // ligação aérea: só como primeiro salto, a partir de uma base aérea pronta
    if (opts.allowAir && du === 0 && level(s.terr[u], 'air_base') > 0 && s.terr[u].owner === p && airReady(game, p, u)) {
      const range = airRange(game, u);
      const tu = map.territories[u];
      for (const v of map.playable) {
        if (v === u || done[v] || !canUse(v)) continue;
        const tv = map.territories[v];
        const d = Math.hypot(tu.lx - tv.lx, tu.ly - tv.ly);
        if (d > range) continue;
        const cost = d / air;
        if (cost < dist[v]) { dist[v] = cost; prev[v] = u; prevKind[v] = 2; heap.push(v, cost); }
      }
    }
  }
  if (!Number.isFinite(dist[dest])) return null;
  const via: number[] = [];
  const kinds: number[] = [];
  for (let v = dest; v >= 0; v = prev[v]) { via.push(v); kinds.push(prevKind[v]); if (prev[v] < 0) break; }
  via.reverse();
  kinds.reverse();
  const path: number[] = [];
  let usedSea = false, usedLand = false, airBase = -1;
  for (let i = 0; i < via.length; i++) {
    const t = map.territories[via[i]];
    if (i > 0) {
      const k = kinds[i];
      if (k === 1) {
        usedSea = true;
        const l = linkBetween(map, via[i - 1], via[i]);
        if (l) {
          const sec = l.sectors[0];
          const [x1, y1, x2, y2] = sec.pts;
          const fromA = sec.a === via[i - 1];
          if (fromA) path.push(x1, y1, x2, y2); else path.push(x2, y2, x1, y1);
        }
      } else if (k === 2) {
        airBase = via[i - 1];
      } else {
        usedLand = true;
        const l = linkBetween(map, via[i - 1], via[i]);
        if (l) {
          // passa pelo meio do setor mais curto da fronteira
          let sec = l.sectors[0];
          for (const x of l.sectors) if (TERRAIN[x.terrain].travel < TERRAIN[sec.terrain].travel) sec = x;
          path.push(sec.mx, sec.my);
        }
      }
    }
    path.push(t.lx, t.ly);
  }
  const mode: TravelPlan['mode'] = airBase >= 0 ? 'air' : usedSea && usedLand ? 'mixed' : usedSea ? 'sea' : 'land';
  return { seconds: dist[dest], via, path, mode, airBase };
}

// --------------------------------------------------------- transferências

export interface TransferPreview {
  ok: boolean;
  reason: string;
  plan: TravelPlan | null;
  cost: number;
  max: number;
  seconds: number;
}

function activeTransfers(game: Game, p: number): number {
  return game.state.transfers.filter((t) => t.owner === p && t.status === 'moving').length;
}

function incomingGuard(game: Game, t: number): number {
  let x = 0;
  for (const tr of game.state.transfers) if (tr.status === 'moving' && tr.kind === 'reserve' && tr.to === t) x += tr.amount;
  return x;
}

/** Prévia de envio de reserva (reforço) ou fundos para um território próprio. */
export function previewTransfer(game: Game, p: number, kind: 'reserve' | 'funds', to: number, amount: number): TransferPreview {
  const s = game.state;
  const pl = s.players[p];
  const st = s.terr[to];
  const none = (reason: string): TransferPreview => ({ ok: false, reason, plan: null, cost: 0, max: 0, seconds: 0 });
  if (!game.map.territories[to]?.playable) return none('Território inválido.');
  if (st.owner !== p) return none('Só é possível enviar para territórios próprios.');
  if (activeTransfers(game, p) >= RULES.mobility.maxActive) return none(`Limite de ${RULES.mobility.maxActive} transferências em andamento.`);
  const sources = kind === 'funds'
    ? game.map.playable.filter((t) => s.terr[t].owner === p && (s.terr[t].capital || level(s.terr[t], 'commercial_hub') > 0))
    : mobilizationPoints(game, p);
  const usable = sources.filter((x) => x !== to);
  if (!usable.length) return none(kind === 'funds' ? 'Os fundos já estão na capital: escolha outro território.' : 'Este território já é um ponto de mobilização.');
  const plan = planTravel(game, p, usable, to, { allowAir: kind === 'reserve' });
  if (!plan) return none('Sem caminho por territórios próprios ou aliados.');
  let max: number;
  let cost: number;
  if (kind === 'reserve') {
    max = Math.max(0, Math.min(pl.reserve, guardCap(game, to) - st.guard - incomingGuard(game, to)));
    cost = RULES.mobility.transferCostK * amount;
    if (max < 1) return { ...none('A reserva local deste território já está no limite (ou falta reserva livre).'), plan };
    if (amount > max + 1e-6) return { ok: false, reason: `Máximo agora: ${fmt(max)}.`, plan, cost, max, seconds: plan.seconds };
    if (cost > pl.treasury) return { ok: false, reason: 'Tesouro insuficiente para o envio.', plan, cost, max, seconds: plan.seconds };
  } else {
    max = Math.max(0, pl.treasury);
    cost = amount;
    if (amount > max) return { ok: false, reason: 'Tesouro insuficiente.', plan, cost, max, seconds: plan.seconds };
  }
  if (!(amount > 0)) return { ok: false, reason: 'Escolha uma quantidade.', plan, cost, max, seconds: plan.seconds };
  return { ok: true, reason: '', plan, cost, max, seconds: plan.seconds };
}

export function createTransfer(
  game: Game,
  p: number,
  kind: TransferKind,
  amount: number,
  plan: TravelPlan,
  extra: Partial<TransferState> = {},
): TransferState {
  const s = game.state;
  const tr: TransferState = {
    id: nextId(s, 'tr'),
    owner: p,
    kind,
    amount,
    from: plan.via[0],
    to: plan.via[plan.via.length - 1],
    path: plan.path,
    via: plan.via,
    mode: plan.mode,
    departS: s.timeS,
    arriveS: s.timeS + Math.max(0.5, plan.seconds),
    status: 'moving',
    recipient: p,
    disputeId: '',
    side: '',
    ...extra,
  };
  if (plan.airBase >= 0) {
    const cd = effectAt(BUILDINGS.air_base.effects.airCooldownS, level(s.terr[plan.airBase], 'air_base'));
    s.players[p].airCooldown[plan.airBase] = s.timeS + cd;
  }
  s.transfers.push(tr);
  return tr;
}

export function sendTransfer(game: Game, p: number, kind: 'reserve' | 'funds', to: number, amount: number): Result {
  const pv = previewTransfer(game, p, kind, to, amount);
  if (!pv.ok || !pv.plan) return fail(pv.reason);
  const pl = game.state.players[p];
  if (kind === 'reserve') {
    pl.reserve -= amount;
    pl.treasury -= pv.cost;
  } else {
    pl.treasury -= amount;
  }
  const tr = createTransfer(game, p, kind, amount, pv.plan);
  if (!pl.isBot) {
    logEvent(game, 'transfer', `${kind === 'reserve' ? 'Reforço' : 'Fundos'} de ${fmt(amount)} a caminho de ${territoryName(game, to)}.`, [p], to);
  }
  return ok(tr.id);
}

/** Devolve reserva local de um território para a reserva livre. */
export function releaseGuard(game: Game, p: number, t: number, amount: number): Result {
  const st = game.state.terr[t];
  if (st.owner !== p) return fail('Território não é seu.');
  if (game.state.disputes.some((d) => d.target === t && (d.status === 'active' || d.status === 'preparing'))) return fail('Território em disputa: a reserva local está comprometida.');
  const a = clamp(amount, 0, st.guard);
  if (a <= 0) return fail('Nada a liberar.');
  st.guard -= a;
  game.state.players[p].reserve += a;
  return ok();
}

/** Chegada e interrupção das transferências. Chamado a cada tick. */
export function stepTransfers(game: Game, onArrive: (tr: TransferState) => void, checkRoutes: boolean): void {
  const s = game.state;
  for (const tr of s.transfers) {
    if (tr.status !== 'moving') continue;
    if (checkRoutes) {
      // interrupção: algum território intermediário deixou de ser transitável
      const passable = passableFor(game, tr.owner);
      const inner = tr.via.slice(0, tr.kind === 'mobilize' || tr.kind === 'support' ? tr.via.length : tr.via.length - 1);
      const broken = inner.find((t) => !passable(t) && !(tr.kind === 'ally_funds' && t === tr.to));
      if (broken !== undefined) {
        tr.status = 'blocked';
        const back = tr.amount * RULES.mobility.blockedReturn;
        const pl = s.players[tr.owner];
        if (tr.kind === 'funds' || tr.kind === 'ally_funds') pl.treasury += back; else pl.reserve += back;
        logEvent(game, 'blocked', `Transferência interrompida: ${playerName(game, tr.owner)} perdeu a passagem por ${territoryName(game, broken)}. ${fmt(back)} retornaram.`, [tr.owner], broken);
        onArrive(tr);
        continue;
      }
    }
    if (s.timeS >= tr.arriveS) {
      tr.status = 'arrived';
      onArrive(tr);
    }
  }
  if (s.transfers.length > 120) s.transfers = s.transfers.filter((t) => t.status === 'moving' || s.timeS - t.arriveS < 2);
}

/** Efeito da chegada de reforços e fundos em territórios. */
export function applyTerritoryArrival(game: Game, tr: TransferState): void {
  const s = game.state;
  if (tr.status !== 'arrived') return;
  const st = s.terr[tr.to];
  const pl = s.players[tr.owner];
  if (tr.kind === 'reserve') {
    if (st.owner !== tr.owner) { pl.reserve += tr.amount; return; }
    const room = Math.max(0, guardCap(game, tr.to) - st.guard);
    const put = Math.min(room, tr.amount);
    st.guard += put;
    pl.reserve += tr.amount - put;
  } else if (tr.kind === 'funds') {
    if (st.owner !== tr.owner) { pl.treasury += tr.amount * 0.5; return; }
    const net = tr.amount * (1 - RULES.mobility.fundsOverhead);
    st.stability = clamp(st.stability + (0.6 * net) / RULES.mobility.fundsPerStability, 0, 100);
    st.infra = clamp(st.infra + (0.4 * net) / RULES.mobility.fundsPerInfra, 0, RULES.infrastructure.max);
  } else if (tr.kind === 'ally_funds') {
    const rec = s.players[tr.recipient];
    if (!rec.eliminated) rec.treasury += tr.amount;
    logEvent(game, 'diplomacy', `${pl.name} enviou ${fmt(tr.amount)} de tesouro para ${rec.name}.`, [tr.owner, tr.recipient]);
  }
}
