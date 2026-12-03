// Números do PaintWar num só lugar. Células são as da grade (≈ 240 mil de
// terra por mapa, 300 mil nos mapas-múndi).
import type { PaintBuildingKind } from './types';

export const PAINT = {
  dt: 0.1,
  /** raio da mancha inicial, em células */
  spawnRadius: 5,
  /** distância mínima entre pontos de nascimento, em células */
  spawnGap: 28,
  startTroops: 1200,
  startGold: 300,

  troops: {
    base: 1500,
    perCell: 5,
    /** cada cidade soma ao teto */
    city: 4000,
    /** recuperação por segundo: (fixa + teto × fração) × (1 − tropas/teto) */
    regenFixed: 20,
    regenShare: 0.028,
    /** acima do teto (perdeu terra ou cidade), as tropas escorrem para ele */
    overflowDecay: 0.05,
  },

  gold: {
    base: 3,
    perCell: 0.005,
    fabrica: 14,
    porto: 6,
    /** cada porto ganha isto por porto de outra facção (comércio), até o limite */
    trade: 1.2,
    tradeCap: 12,
  },

  fight: {
    /** tropas gastas por célula livre (× custo do terreno) */
    neutral: 2.5,
    /** tropas gastas por célula inimiga: fixo + densidade do defensor × fator */
    enemyBase: 2.5,
    enemyDensity: 1.4,
    /** o defensor perde densidade × fator por célula perdida */
    defenderLoss: 0.85,
    /** fração da frente que avança por passo */
    rateNeutral: 0.14,
    rateEnemy: 0.05,
    /** a frente puxa para o ponto clicado nesta escala (células) */
    focusScale: 36,
    /** recuar devolve esta fração das tropas da frente */
    retreatKeep: 0.75,
  },

  /** proteção inicial: ninguém ataca outra facção (tribos podem ser atacadas) */
  protectS: 90,

  build: {
    cost: { cidade: 1200, fabrica: 800, forte: 600, porto: 900 } as Record<PaintBuildingKind, number>,
    /** cada obra do mesmo tipo encarece a próxima */
    growth: 1.4,
    /** distância mínima entre obras, em células */
    gap: 8,
    fortRadius: 16,
    /** quanto o forte multiplica a defesa das células próximas */
    fortMult: 2.2,
  },

  boat: {
    /** células por segundo pela água */
    speed: 30,
    /** barcos ao mesmo tempo: base + 1 por porto */
    max: 3,
    minTroops: 40,
    /** trajeto máximo em células */
    maxPath: 2400,
  },

  solvent: {
    cost: 3000,
    growth: 1.35,
    radius: 10,
    /** células por segundo do disparo */
    speed: 80,
    cooldownS: 20,
  },

  tribe: {
    /** tribos têm teto de tropas menor */
    capMult: 0.6,
    minRadius: 7,
    maxRadius: 12,
  },

  victory: {
    goal: 0.7,
  },

  events: { keep: 60 },
} as const;

export const BUILDING_INFO: Record<PaintBuildingKind, { name: string; hint: string }> = {
  cidade: { name: 'Cidade', hint: `Mais ${PAINT.troops.city.toLocaleString('pt-BR')} no teto de tropas, que também se recuperam mais rápido.` },
  fabrica: { name: 'Fábrica', hint: `Mais ${PAINT.gold.fabrica} de ouro por segundo.` },
  forte: { name: 'Forte', hint: `Defesa ${String(PAINT.build.fortMult).replace('.', ',')}× num raio de ${PAINT.build.fortRadius} células. Some se a célula for tomada.` },
  porto: { name: 'Porto', hint: 'Só na costa. Ouro do comércio com os portos dos outros e um barco a mais ao mesmo tempo.' },
};

export const BUILDING_ORDER: PaintBuildingKind[] = ['cidade', 'fabrica', 'forte', 'porto'];

/** Tons das tribos neutras: pedras claras e foscas, longe das cores das facções. */
export const TRIBE_TONES: Array<{ fill: string; ink: string }> = [
  { fill: '#A79C88', ink: '#5B5245' },
  { fill: '#9C9F92', ink: '#50544A' },
  { fill: '#B3A18C', ink: '#625342' },
  { fill: '#958C86', ink: '#4D4641' },
  { fill: '#A8A48F', ink: '#5A5746' },
  { fill: '#9E9589', ink: '#544C43' },
];

const TRIBE_FIRST = ['Tribo', 'Clã', 'Povo', 'Gente', 'Aldeia', 'Confraria'];
const TRIBE_SECOND = [
  'da Pedra Lisa', 'do Corvo Branco', 'da Maré Baixa', 'da Chuva Mansa', 'do Vale Fundo', 'da Lua Nova', 'do Cobre', 'das Areias',
  'do Rio Claro', 'da Serra Fria', 'do Junco', 'da Brasa', 'do Vento Norte', 'das Garças', 'do Barro Vermelho', 'da Colina Torta',
  'do Sal', 'da Névoa', 'do Lago Escuro', 'das Abelhas', 'do Carvalho', 'da Ponte Velha', 'do Trigo', 'da Concha',
];

/** Nome de tribo a partir de um número sorteado (sem repetir dentro da partida). */
export function tribeName(k: number): string {
  const a = TRIBE_FIRST[k % TRIBE_FIRST.length];
  const b = TRIBE_SECOND[Math.floor(k / TRIBE_FIRST.length) % TRIBE_SECOND.length];
  return `${a} ${b}`;
}

export const TRIBE_NAME_COUNT = TRIBE_FIRST.length * TRIBE_SECOND.length;
