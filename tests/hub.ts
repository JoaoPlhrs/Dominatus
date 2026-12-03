// Salas em memória para os testes de rede: fazem o papel dos relays e dos
// canais WebRTC; as mensagens passam por JSON como na rede.
import type { NetMessage, NetRoom } from '../src/net/transport';

export function memoryHub() {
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

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(cond: () => boolean, ms = 4000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('tempo esgotado');
    await wait(10);
  }
}
