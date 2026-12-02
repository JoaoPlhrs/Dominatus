// Modificadores de terreno dos setores de fronteira. São rótulos de jogo:
// mudam a resistência e o ritmo de uma disputa abstrata, nada além disso.

export type TerrainId =
  | 'planicie'
  | 'floresta'
  | 'colinas'
  | 'planalto'
  | 'montanha'
  | 'deserto'
  | 'pantano'
  | 'tundra'
  | 'estreito'
  | 'travessia';

export interface TerrainRule {
  label: string;
  /** multiplica a resistência de quem defende pelo setor */
  defense: number;
  /** multiplica a velocidade de resolução (menor = disputa mais longa) */
  pace: number;
  /** multiplica o tempo de deslocamento ao cruzar o setor */
  travel: number;
  hint: string;
}

export const TERRAIN: Record<TerrainId, TerrainRule> = {
  planicie: { label: 'Planície', defense: 1.0, pace: 1.0, travel: 1.0, hint: 'Terreno aberto: sem bônus para nenhum lado.' },
  floresta: { label: 'Floresta', defense: 1.12, pace: 0.85, travel: 1.15, hint: 'Terreno difícil: disputa mais lenta, defesa um pouco maior.' },
  colinas: { label: 'Colinas', defense: 1.18, pace: 0.85, travel: 1.15, hint: 'Terreno difícil: defesa maior.' },
  planalto: { label: 'Planalto', defense: 1.1, pace: 0.9, travel: 1.1, hint: 'Defesa um pouco maior.' },
  montanha: { label: 'Serra', defense: 1.4, pace: 0.65, travel: 1.35, hint: 'Terreno difícil: defesa muito maior e disputa lenta.' },
  deserto: { label: 'Deserto', defense: 1.05, pace: 0.8, travel: 1.25, hint: 'Deslocamento lento.' },
  pantano: { label: 'Alagado', defense: 1.22, pace: 0.7, travel: 1.3, hint: 'Terreno difícil: disputa lenta.' },
  tundra: { label: 'Tundra', defense: 1.12, pace: 0.75, travel: 1.3, hint: 'Deslocamento lento.' },
  estreito: { label: 'Estreito', defense: 1.2, pace: 0.8, travel: 1.2, hint: 'Passagem curta pelo mar: não exige base naval.' },
  travessia: { label: 'Travessia marítima', defense: 1.35, pace: 0.6, travel: 1.0, hint: 'Exige base naval no território de partida.' },
};

export const TERRAIN_IDS = Object.keys(TERRAIN) as TerrainId[];
