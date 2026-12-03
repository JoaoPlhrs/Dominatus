// Formato dos arquivos public/maps/<id>.json gerados por scripts/maps.
import type { TerrainId } from '../config/terrain';

export interface MapTerritoryJSON {
  id: string;
  name: string;
  country: string;
  iso: string;
  continent: string;
  playable: boolean;
  area: number;
  popM: number;
  gdppc: number;
  income: number;
  coastal: boolean;
  /** [x, y, raio do maior círculo inscrito] */
  label: [number, number, number];
  bbox: [number, number, number, number];
  /** anéis como listas planas x,y,x,y… */
  rings: number[][];
}

export interface MapSectorJSON {
  id: string;
  km: number;
  terrain: TerrainId;
  pts: number[];
}

export interface MapBorderJSON {
  a: number;
  b: number;
  km: number;
  sectors: MapSectorJSON[];
}

export interface MapSeaLinkJSON {
  a: number;
  b: number;
  km: number;
  kind: 'estreito' | 'travessia';
  pts: [number, number, number, number];
}

export interface MapCountryJSON {
  iso: string;
  name: string;
  label: [number, number, number];
  territories: number[];
}

export interface MapJSON {
  id: string;
  name: string;
  blurb: string;
  source: string;
  width: number;
  height: number;
  victoryShare: number;
  outline: number[];
  territories: MapTerritoryJSON[];
  borders: MapBorderJSON[];
  seaLinks: MapSeaLinkJSON[];
  countries: MapCountryJSON[];
}

export interface MapIndexEntry {
  id: string;
  name: string;
  blurb: string;
  territories: number;
  /** meta de domínio sugerida para o mapa (o jogador pode mudar) */
  victoryShare?: number;
  /** mapa real (Natural Earth) ou fictício (gerado por procedimento) */
  kind?: 'real' | 'fictional';
  /** mapa muito grande: carrega e desenha com cuidados extras */
  big?: boolean;
}
