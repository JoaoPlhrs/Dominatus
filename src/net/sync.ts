// Sincronização do estado da partida do anfitrião para os clientes.
//
// O anfitrião roda o motor; os clientes só desenham. A cada ~250 ms o
// anfitrião manda uma diferença compacta:
//   - campos de topo simples (tempo, fase, vencedor...) quando mudam;
//   - listas (jogadores, disputas, envios, rotas, acordos): só os itens e
//     campos que mudaram, e a ordem dos itens quando ela muda;
//   - territórios: dono, capital, obras e reserva local quando mudam, e os
//     campos que variam devagar (população, estabilidade, infraestrutura)
//     numa fatia rotativa, de modo que todo o mapa se renova a cada ~2 s;
//   - eventos e registro dos bots: só os novos.
// Números são arredondados para encurtar as mensagens.
import type { GameState, TerritoryState } from '../game/state/types';

export const SLOW_SLICES = 8;

/** campos de topo enviados inteiros quando mudam */
const WHOLE_KEYS = ['tick', 'timeS', 'phase', 'rng', 'nextId', 'winner', 'domination', 'eventSeq', 'settings'] as const;

type WholeKey = (typeof WHOLE_KEYS)[number];

/** listas sincronizadas item a item (jogadores pelo índice, o resto pelo id) */
const LIST_KEYS = ['players', 'disputes', 'transfers', 'tradeRoutes', 'alliances', 'treaties', 'proposals'] as const;
type ListKey = (typeof LIST_KEYS)[number];

/**
 * Campos que o cliente não precisa receber: memória interna dos bots e a
 * decomposição econômica, que o cliente recalcula com o próprio estado.
 */
const SKIP_FIELDS = new Set(['botMemory', 'botNextS', 'econ']);

export interface ListPatch {
  /** ordem completa dos ids, só quando muda */
  ids?: Array<string | number>;
  /** [id, campos que mudaram] (item novo: todos os campos) */
  upd: Array<[string | number, Record<string, unknown>]>;
}

export interface StateDiff {
  /** sequência da diferença (para detectar perdas) */
  n: number;
  whole: Partial<Pick<GameState, WholeKey>>;
  lists: Partial<Record<ListKey, ListPatch>>;
  /** [índice, dono, capital(0/1), reserva local, mudou em, obras] */
  fast: Array<[number, number, number, number, number, TerritoryState['buildings']]>;
  /** [índice, pop, popCap, estabilidade, infra] */
  slow: Array<[number, number, number, number, number]>;
  events: GameState['events'];
  botLog: GameState['botLog'];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Arredonda números não inteiros em qualquer profundidade (cópia). */
export function compact<T>(v: T): T {
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isInteger(x) ? r3(x) : x))) as T;
}

function buildingsKey(b: TerritoryState['buildings']): string {
  let k = '';
  for (const [type, slot] of Object.entries(b)) {
    if (!slot) continue;
    k += `${type}${slot.level}`;
    if (slot.work) k += `w${slot.work.toLevel}:${Math.floor(slot.work.elapsed)}/${slot.work.duration}`;
    k += ';';
  }
  return k;
}

function fastKey(t: TerritoryState): string {
  return `${t.owner}|${t.capital ? 1 : 0}|${Math.round(t.guard)}|${t.changedAtS}|${buildingsKey(t.buildings)}`;
}

/** Lado do anfitrião: lembra o que já foi enviado e gera diferenças. */
const keyOf = (k: ListKey, item: { id?: string }, i: number): string | number => (k === 'players' ? i : item.id ?? i);

export class DiffEncoder {
  private whole = new Map<string, string>();
  private lists = new Map<ListKey, { order: string; items: Map<string | number, Map<string, string>> }>();
  private fast: string[] = [];
  private slice = 0;
  private eventSeq = 0;
  private botLogT = -1;
  private botLogLen = 0;
  private n = 0;

  /** Estado completo (entrada na partida ou ressincronização). */
  snapshot(state: GameState): GameState {
    return compact(state);
  }

  /** Volta a considerar tudo como não enviado (depois de um snapshot). */
  reset(state: GameState): void {
    this.whole.clear();
    for (const k of WHOLE_KEYS) this.whole.set(k, JSON.stringify(state[k]));
    this.lists.clear();
    for (const k of LIST_KEYS) this.listPatch(state, k);
    this.fast = state.terr.map(fastKey);
    this.eventSeq = state.eventSeq;
    this.botLogLen = state.botLog.length;
    this.botLogT = state.botLog.at(-1)?.tS ?? -1;
  }

  private listPatch(state: GameState, k: ListKey): ListPatch | null {
    const arr = state[k] as unknown as Array<Record<string, unknown>>;
    let mem = this.lists.get(k);
    if (!mem) { mem = { order: '', items: new Map() }; this.lists.set(k, mem); }
    const ids = arr.map((it, i) => keyOf(k, it as { id?: string }, i));
    const order = ids.join(',');
    const patch: ListPatch = { upd: [] };
    if (order !== mem.order) { patch.ids = ids; mem.order = order; }
    const keep = new Set(ids);
    for (const id of mem.items.keys()) if (!keep.has(id)) mem.items.delete(id);
    arr.forEach((it, i) => {
      const id = ids[i];
      let fields = mem.items.get(id);
      if (!fields) { fields = new Map(); mem.items.set(id, fields); }
      let changed: Record<string, unknown> | null = null;
      for (const [f, v] of Object.entries(it)) {
        if (SKIP_FIELDS.has(f)) continue;
        const js = JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isInteger(x) ? r2(x) : x));
        if (fields.get(f) !== js) {
          fields.set(f, js);
          (changed ??= {})[f] = JSON.parse(js ?? 'null');
        }
      }
      if (changed) patch.upd.push([id, changed]);
    });
    return patch.ids || patch.upd.length ? patch : null;
  }

  diff(state: GameState): StateDiff {
    const d: StateDiff = { n: ++this.n, whole: {}, lists: {}, fast: [], slow: [], events: [], botLog: [] };
    for (const k of WHOLE_KEYS) {
      const js = JSON.stringify(state[k]);
      if (this.whole.get(k) !== js) {
        this.whole.set(k, js);
        (d.whole as Record<string, unknown>)[k] = compact(state[k]);
      }
    }
    for (const k of LIST_KEYS) {
      const p = this.listPatch(state, k);
      if (p) d.lists[k] = p;
    }
    const terr = state.terr;
    for (let i = 0; i < terr.length; i++) {
      const t = terr[i];
      const k = fastKey(t);
      if (this.fast[i] !== k) {
        this.fast[i] = k;
        d.fast.push([i, t.owner, t.capital ? 1 : 0, r2(t.guard), t.changedAtS, compact(t.buildings)]);
      }
    }
    // até ~80 territórios por diferença: mapas grandes renovam em mais tempo
    const slices = Math.max(SLOW_SLICES, Math.ceil(terr.length / 80));
    const slice = this.slice++ % slices;
    for (let i = slice; i < terr.length; i += slices) {
      const t = terr[i];
      if (t.popCap <= 0 && t.owner < 0) continue;
      d.slow.push([i, r3(t.pop), r3(t.popCap), r2(t.stability), r2(t.infra)]);
    }
    if (state.eventSeq !== this.eventSeq) {
      d.events = state.events.filter((e) => e.id > this.eventSeq);
      this.eventSeq = state.eventSeq;
    }
    // o registro dos bots é cortado no início: manda o que veio depois do último enviado
    const log = state.botLog;
    if (log.length && (log.length !== this.botLogLen || log.at(-1)!.tS !== this.botLogT)) {
      let from = log.length;
      while (from > 0 && log[from - 1].tS > this.botLogT) from--;
      d.botLog = log.slice(from);
      this.botLogLen = log.length;
      this.botLogT = log.at(-1)!.tS;
    }
    return d;
  }
}

/**
 * Lado do cliente: aplica a diferença no próprio objeto de estado (as
 * referências da interface continuam válidas). `me` é o assento local.
 */
export function applyDiff(state: GameState, d: StateDiff, me: number, keepEvents = 400): void {
  for (const [k, v] of Object.entries(d.whole)) (state as unknown as Record<string, unknown>)[k] = v;
  for (const [k, p] of Object.entries(d.lists) as Array<[ListKey, ListPatch]>) {
    const arr = state[k] as unknown as Array<Record<string, unknown>>;
    const byId = new Map<string | number, Record<string, unknown>>();
    arr.forEach((it, i) => byId.set(keyOf(k, it as { id?: string }, i), it));
    for (const [id, fields] of p.upd) {
      const it = byId.get(id);
      if (it) Object.assign(it, fields);
      else byId.set(id, { ...fields });
    }
    if (p.ids) {
      const next = p.ids.map((id) => byId.get(id)).filter((x): x is Record<string, unknown> => !!x);
      (state as unknown as Record<string, unknown>)[k] = next;
    }
  }
  for (const [i, owner, capital, guard, changedAtS, buildings] of d.fast) {
    const t = state.terr[i];
    if (!t) continue;
    t.owner = owner;
    t.capital = capital === 1;
    t.guard = guard;
    t.changedAtS = changedAtS;
    t.buildings = buildings;
  }
  for (const [i, pop, popCap, stability, infra] of d.slow) {
    const t = state.terr[i];
    if (!t) continue;
    t.pop = pop;
    t.popCap = popCap;
    t.stability = stability;
    t.infra = infra;
  }
  if (d.events.length) {
    const have = state.events.length ? state.events[state.events.length - 1].id : 0;
    for (const e of d.events) if (e.id > have) state.events.push({ ...e, important: e.players.includes(me) });
    if (state.events.length > keepEvents) state.events.splice(0, state.events.length - keepEvents);
  }
  if (d.botLog.length) {
    state.botLog.push(...d.botLog);
    if (state.botLog.length > 300) state.botLog.splice(0, state.botLog.length - 300);
  }
  state.human = me;
}

/** Prepara um snapshot recebido para o assento local. */
export function adoptSnapshot(snap: GameState, me: number): GameState {
  snap.human = me;
  for (const e of snap.events) e.important = e.players.includes(me);
  return snap;
}
