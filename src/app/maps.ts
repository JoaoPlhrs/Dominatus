// Carrega os mapas gerados (public/maps) com caminho relativo, para funcionar
// em subpastas e como Artifact.
import { buildGameMap, type GameMap } from '../game/map/graph';
import type { MapIndexEntry, MapJSON } from '../game/map/types';

const cache = new Map<string, Promise<GameMap>>();

export function loadMap(id: string): Promise<GameMap> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`maps/${id}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`Não foi possível carregar o mapa (${r.status}).`);
        return r.json() as Promise<MapJSON>;
      })
      .then(buildGameMap);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

export function loadIndex(): Promise<MapIndexEntry[]> {
  return fetch('maps/index.json').then((r) => {
    if (!r.ok) throw new Error('Não foi possível carregar a lista de mapas.');
    return r.json() as Promise<MapIndexEntry[]>;
  });
}
