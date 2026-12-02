// Construções. Todas são estruturas de jogo com efeitos numéricos abstratos.
// Custos sobem com o nível e com a quantidade que a facção já possui do
// mesmo tipo (proteção contra "bola de neve").

export type BuildingType = 'urban_center' | 'land_base' | 'air_base' | 'naval_base' | 'city_defense' | 'commercial_hub';

export interface BuildingLevel {
  cost: number;
  timeS: number;
  /** manutenção em tesouro por segundo */
  upkeep: number;
}

export interface BuildingRule {
  type: BuildingType;
  name: string;
  short: string;
  /** frase curta do efeito, para tooltips */
  summary: string;
  levels: BuildingLevel[];
  coastalOnly?: boolean;
  /** efeitos por nível (índice 0 = nível I) */
  effects: {
    popCap?: number[]; // +fração da capacidade populacional
    growth?: number[]; // +fração do crescimento
    income?: number[]; // +fração da renda local
    reserveCap?: number[]; // +reserva máxima
    reserveRegen?: number[]; // +fração da geração de reserva da facção
    readinessRegen?: number[]; // +fração da recuperação de prontidão
    guardCap?: number[]; // +reserva local máxima no território
    connection?: number[]; // +fração da força de disputas que partem daqui
    airRange?: number[]; // alcance em frações da largura do mapa
    airCooldownS?: number[];
    seaSpeed?: number[]; // +fração da velocidade marítima
    tradeSlots?: number[];
    tradeValue?: number[]; // +fração do valor de rotas comerciais
    defense?: number[]; // +fração da resistência
    stabilityShield?: number[]; // fração da perda de estabilidade evitada
    popShield?: number[]; // fração da perda de população evitada na troca de dono
    infraGrowth?: number[]; // pontos de infraestrutura por minuto
  };
}

export const BUILDINGS: Record<BuildingType, BuildingRule> = {
  urban_center: {
    type: 'urban_center',
    name: 'Centro urbano',
    short: 'Urbano',
    summary: 'Mais capacidade populacional, crescimento e renda local.',
    levels: [
      { cost: 170, timeS: 12, upkeep: 0.35 },
      { cost: 300, timeS: 18, upkeep: 0.7 },
      { cost: 480, timeS: 26, upkeep: 1.15 },
    ],
    effects: { popCap: [0.25, 0.5, 0.8], growth: [0.35, 0.7, 1.1], income: [0.1, 0.2, 0.32], infraGrowth: [1.2, 2.2, 3.4] },
  },
  land_base: {
    type: 'land_base',
    name: 'Base terrestre',
    short: 'Base',
    summary: 'Mais reserva máxima e prontidão; ponto de mobilização para disputas.',
    levels: [
      { cost: 210, timeS: 15, upkeep: 0.55 },
      { cost: 360, timeS: 22, upkeep: 1.0 },
      { cost: 560, timeS: 30, upkeep: 1.6 },
    ],
    effects: {
      reserveCap: [110, 240, 400],
      reserveRegen: [0.08, 0.17, 0.27],
      readinessRegen: [0.4, 0.8, 1.25],
      guardCap: [50, 100, 160],
      connection: [0.1, 0.17, 0.25],
    },
  },
  air_base: {
    type: 'air_base',
    name: 'Base aérea',
    short: 'Aérea',
    summary: 'Ligação rápida com territórios próprios e aliados dentro do alcance; recarga entre usos.',
    levels: [
      { cost: 400, timeS: 22, upkeep: 1.3 },
      { cost: 620, timeS: 30, upkeep: 2.1 },
      { cost: 880, timeS: 40, upkeep: 3.0 },
    ],
    effects: { airRange: [0.14, 0.2, 0.27], airCooldownS: [24, 17, 11] },
  },
  naval_base: {
    type: 'naval_base',
    name: 'Base naval',
    short: 'Naval',
    summary: 'Habilita travessias marítimas e rotas pelo mar a partir deste território costeiro.',
    coastalOnly: true,
    levels: [
      { cost: 240, timeS: 16, upkeep: 0.65 },
      { cost: 400, timeS: 24, upkeep: 1.1 },
      { cost: 600, timeS: 32, upkeep: 1.75 },
    ],
    effects: { seaSpeed: [0.15, 0.32, 0.5], tradeValue: [0.15, 0.3, 0.45] },
  },
  city_defense: {
    type: 'city_defense',
    name: 'Defesa urbana',
    short: 'Defesa',
    summary: 'Mais resistência e menos perda de estabilidade e população durante disputas.',
    levels: [
      { cost: 150, timeS: 10, upkeep: 0.35 },
      { cost: 260, timeS: 15, upkeep: 0.7 },
      { cost: 420, timeS: 22, upkeep: 1.1 },
    ],
    effects: { defense: [0.22, 0.42, 0.65], stabilityShield: [0.3, 0.5, 0.7], popShield: [0.3, 0.55, 0.8] },
  },
  commercial_hub: {
    type: 'commercial_hub',
    name: 'Centro comercial',
    short: 'Comércio',
    summary: 'Mais renda local e vagas para rotas comerciais.',
    levels: [
      { cost: 220, timeS: 14, upkeep: 0.45 },
      { cost: 380, timeS: 20, upkeep: 0.85 },
      { cost: 590, timeS: 28, upkeep: 1.35 },
    ],
    effects: { income: [0.25, 0.5, 0.8], tradeSlots: [1, 2, 3], tradeValue: [0.2, 0.4, 0.6], infraGrowth: [0.8, 1.5, 2.3] },
  },
};

export const BUILDING_TYPES = Object.keys(BUILDINGS) as BuildingType[];

/** Ordem usada nos painéis. */
export const BUILDING_ORDER: BuildingType[] = ['urban_center', 'commercial_hub', 'city_defense', 'land_base', 'naval_base', 'air_base'];

export const BUILDING_LIMITS = {
  /** tipos diferentes de construção por território */
  perTerritory: 3,
  /** custo extra por construção do mesmo tipo que a facção já tem (fração) */
  repeatCostStep: 0.07,
  /** reembolso ao cancelar uma obra em andamento */
  cancelRefund: 0.8,
  /** reembolso ao desmontar (fração do custo do nível atual) */
  demolishRefund: 0.25,
};

export function effectAt(arr: number[] | undefined, level: number): number {
  if (!arr || level <= 0) return 0;
  return arr[Math.min(level, arr.length) - 1];
}
