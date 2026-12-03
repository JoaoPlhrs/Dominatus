// Transporte entre navegadores. Em produção: WebRTC (dados ponto a ponto)
// com a descoberta feita por relays públicos do protocolo Nostr, via a
// biblioteca Trystero — não há servidor do jogo. Para testes no mesmo
// navegador (?net=local) existe um transporte por BroadcastChannel.
export interface NetMessage {
  t: string;
  d?: unknown;
}

export interface NetRoom {
  selfId: string;
  send(msg: NetMessage, to?: string): void;
  onMessage(fn: (msg: NetMessage, from: string) => void): void;
  onJoin(fn: (peerId: string) => void): void;
  onLeave(fn: (peerId: string) => void): void;
  peers(): string[];
  leave(): void;
}

export const APP_ID = 'dominatus-territorial-v1';

function params(): URLSearchParams {
  try {
    return new URLSearchParams(window.location.search);
  } catch {
    return new URLSearchParams();
  }
}

export function transportKind(): 'local' | 'p2p' {
  return params().get('net') === 'local' ? 'local' : 'p2p';
}

let custom: ((roomId: string) => Promise<NetRoom>) | null = null;

/** Troca o transporte (testes). */
export function setTransport(fn: ((roomId: string) => Promise<NetRoom>) | null): void {
  custom = fn;
}

export async function openRoom(roomId: string): Promise<NetRoom> {
  if (custom) return custom(roomId);
  return transportKind() === 'local' ? localRoom(roomId) : p2pRoom(roomId);
}

// ------------------------------------------------------------ WebRTC (Trystero)

async function p2pRoom(roomId: string): Promise<NetRoom> {
  const { joinRoom } = await import('trystero');
  const relay = params().get('relay');
  const room = joinRoom(
    {
      appId: APP_ID,
      identity: 'none',
      relayConfig: relay ? { urls: relay.split(','), redundancy: 1, warnOnRelayFailure: false } : { warnOnRelayFailure: false },
    },
    roomId,
  );
  const action = room.makeAction<string>('msg');
  const self = await room.getSelf();
  const joinFns: Array<(id: string) => void> = [];
  const leaveFns: Array<(id: string) => void> = [];
  room.onPeerJoin(({ peerId }) => { for (const f of joinFns) f(peerId); });
  room.onPeerLeave(({ peerId }) => { for (const f of leaveFns) f(peerId); });
  return {
    selfId: self.peerId,
    send: (msg, to) => { void action.send(JSON.stringify(msg), to ? { target: to } : undefined).catch(() => {}); },
    onMessage: (fn) => {
      action.onMessage((data, ctx) => {
        let msg: NetMessage;
        try { msg = JSON.parse(String(data)) as NetMessage; } catch { return; }
        if (msg && typeof msg.t === 'string') fn(msg, ctx.peerId);
      });
    },
    onJoin: (fn) => { joinFns.push(fn); },
    onLeave: (fn) => { leaveFns.push(fn); },
    peers: () => Object.keys(room.getPeers()),
    leave: () => { void room.leave().catch(() => {}); },
  };
}

// ------------------------------------------------------------ mesmo navegador

type LocalFrame =
  | { k: 'hello' | 'here' | 'bye' | 'ping'; from: string; to?: string }
  | { k: 'msg'; from: string; to?: string; msg: NetMessage };

function localRoom(roomId: string): NetRoom {
  const selfId = Math.random().toString(36).slice(2, 12);
  const ch = new BroadcastChannel(`dominatus:${roomId}`);
  const seen = new Map<string, number>();
  const msgFns: Array<(m: NetMessage, from: string) => void> = [];
  const joinFns: Array<(id: string) => void> = [];
  const leaveFns: Array<(id: string) => void> = [];
  const post = (f: LocalFrame) => ch.postMessage(f);
  const join = (id: string) => {
    const known = seen.has(id);
    seen.set(id, Date.now());
    if (!known) for (const f of joinFns) f(id);
  };
  const drop = (id: string) => {
    if (!seen.delete(id)) return;
    for (const f of leaveFns) f(id);
  };
  ch.onmessage = (e: MessageEvent<LocalFrame>) => {
    const f = e.data;
    if (!f || f.from === selfId || (f.to && f.to !== selfId)) return;
    if (f.k === 'hello') { post({ k: 'here', from: selfId, to: f.from }); join(f.from); }
    else if (f.k === 'here' || f.k === 'ping') join(f.from);
    else if (f.k === 'bye') drop(f.from);
    else if (f.k === 'msg') { join(f.from); for (const fn of msgFns) fn(f.msg, f.from); }
  };
  const beat = setInterval(() => {
    post({ k: 'ping', from: selfId });
    const now = Date.now();
    for (const [id, t] of seen) if (now - t > 6000) drop(id);
  }, 1500);
  const bye = () => post({ k: 'bye', from: selfId });
  window.addEventListener('pagehide', bye);
  setTimeout(() => post({ k: 'hello', from: selfId }), 0);
  return {
    selfId,
    send: (msg, to) => post({ k: 'msg', from: selfId, to, msg }),
    onMessage: (fn) => { msgFns.push(fn); },
    onJoin: (fn) => { joinFns.push(fn); },
    onLeave: (fn) => { leaveFns.push(fn); },
    peers: () => [...seen.keys()],
    leave: () => {
      clearInterval(beat);
      window.removeEventListener('pagehide', bye);
      bye();
      ch.close();
    },
  };
}
