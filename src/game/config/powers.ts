// Cartas de potência do modo Ascensão. Cada carta é um estilo de governo:
// alguns modificadores numéricos e UMA mecânica própria — um decreto ativo
// (com recarga) ou uma regra passiva que muda como a partida é jogada.
// As inspirações são históricas e servem só de tema; nada aqui julga
// regimes reais. Todos os números são parâmetros de protótipo.

export type PowerId =
  | 'imperio' | 'quartel' | 'mercado' | 'mercantil' | 'talassocracia' | 'horda' | 'federacao' | 'fervor'
  | 'tecnocracia' | 'autocracia' | 'liga' | 'bem_estar' | 'hegemonia' | 'vanguarda' | 'fortaleza' | 'petroestado';

/** Multiplicadores (1 = neutro) e somas (0 = neutro) aplicados pela carta. */
export interface PowerMods {
  income: number;
  admin: number;
  reserveCap: number;
  reserveRegen: number;
  buildCost: number;
  buildTime: number;
  tradeValue: number;
  tradeSlots: number;
  attack: number;
  attackNeutral: number;
  defense: number;
  prep: number;
  landSpeed: number;
  seaSpeed: number;
  airSpeed: number;
  stabilityTarget: number;
  afterConquest: number;
  popGrowth: number;
  maxAllies: number;
  buyReserve: number;
  sizePenalty: number;
}

export const NEUTRAL_MODS: PowerMods = {
  income: 1, admin: 1, reserveCap: 1, reserveRegen: 1, buildCost: 1, buildTime: 1, tradeValue: 1, tradeSlots: 0,
  attack: 1, attackNeutral: 1, defense: 1, prep: 1, landSpeed: 1, seaSpeed: 1, airSpeed: 1,
  stabilityTarget: 0, afterConquest: 0, popGrowth: 1, maxAllies: 0, buyReserve: 1, sizePenalty: 1,
};

/** Alvo do decreto: nenhum, território próprio, território neutro vizinho ou facção rival. */
export type PowerTarget = 'none' | 'own' | 'neutral' | 'rival';

export interface PowerDef {
  id: PowerId;
  name: string;
  /** de onde vem a ideia, em uma frase */
  inspiration: string;
  /** como a carta muda a partida, em uma frase */
  summary: string;
  mods: Partial<PowerMods>;
  /** linhas curtas dos modificadores, para a carta */
  modsText: string[];
  mechanic: {
    kind: 'active' | 'passive';
    name: string;
    text: string;
    cooldownS?: number;
    target?: PowerTarget;
  };
  /** tesselas do brasão da carta: 7×7, "#" cheia, "+" realce */
  emblem: string[];
}

export const POWERS: Record<PowerId, PowerDef> = {
  imperio: {
    id: 'imperio',
    name: 'Coroa Imperial',
    inspiration: 'Inspirada nos impérios coloniais europeus.',
    summary: 'Cresce comprando terra neutra e administra domínios vastos com folga.',
    mods: { admin: 0.7, attackNeutral: 1.15, stabilityTarget: -4 },
    modsText: ['Custo administrativo −30%', 'Força contra neutros +15%', 'Estabilidade-alvo −4'],
    mechanic: {
      kind: 'active', name: 'Anexação', target: 'neutral', cooldownS: 75,
      text: 'Toma um território neutro vizinho sem disputa, pagando em tesouro conforme a resistência dele.',
    },
    emblem: ['.......', '#..#..#', '##+#+##', '#######', '#+###+#', '#######', '.......'],
  },
  quartel: {
    id: 'quartel',
    name: 'Estado-Quartel',
    inspiration: 'Inspirado no militarismo prussiano.',
    summary: 'Reserva grande e rápida; a economia sustenta o exército, não o contrário.',
    mods: { reserveCap: 1.3, reserveRegen: 1.25, income: 0.88 },
    modsText: ['Limite de reserva +30%', 'Regeneração de reserva +25%', 'Renda −12%'],
    mechanic: {
      kind: 'active', name: 'Mobilização Geral', cooldownS: 150,
      text: 'Soma metade do limite de reserva à reserva livre na hora (até 1,5× o limite). Todos os seus territórios perdem 12 de estabilidade.',
    },
    emblem: ['...#...', '..###..', '...#...', '#######', '.#+#+#.', '.#####.', '..#.#..'],
  },
  mercado: {
    id: 'mercado',
    name: 'Socialismo de Mercado',
    inspiration: 'Inspirado no modelo chinês: mercado aberto sob planejamento do Estado.',
    summary: 'Obras baratas e zonas econômicas que puxam a renda de poucos territórios.',
    mods: { buildCost: 0.8, buildTime: 0.85, stabilityTarget: 4 },
    modsText: ['Obras −20% de custo', 'Obras 15% mais rápidas', 'Estabilidade-alvo +4'],
    mechanic: {
      kind: 'active', name: 'Zona Econômica Especial', target: 'own', cooldownS: 30,
      text: 'Marca um território seu como zona especial: renda ×1,75 e infraestrutura crescendo mais rápido. Até 3 zonas; a quarta substitui a mais antiga.',
    },
    emblem: ['#######', '#+...+#', '#.###.#', '#.#+#.#', '#.###.#', '#+...+#', '#######'],
  },
  mercantil: {
    id: 'mercantil',
    name: 'República Mercantil',
    inspiration: 'Inspirada em Veneza e nas cidades da Liga Hanseática.',
    summary: 'Muitas rotas comerciais e exércitos contratados quando a guerra chega.',
    mods: { tradeSlots: 3, tradeValue: 1.3, reserveCap: 0.85 },
    modsText: ['+3 rotas comerciais', 'Rotas rendem +30%', 'Limite de reserva −15%'],
    mechanic: {
      kind: 'active', name: 'Contratar Mercenários', cooldownS: 60,
      text: 'Compra até 60 de reserva a 2,2 de tesouro por ponto, sem a alta de preço perto do limite.',
    },
    emblem: ['...#...', '..#+#..', '.#...#.', '#######', '..#.#..', '.##.##.', '#######'],
  },
  talassocracia: {
    id: 'talassocracia',
    name: 'Talassocracia',
    inspiration: 'Inspirada nas potências navais, da Atenas antiga à Grã-Bretanha do século XIX.',
    summary: 'Domina o mar: travessias rápidas e desembarques fortes.',
    mods: { seaSpeed: 1.6 },
    modsText: ['Deslocamento por mar +60%', 'Territórios costeiros rendem +10%'],
    mechanic: {
      kind: 'passive', name: 'Desembarque',
      text: 'Disputas lançadas por travessias marítimas têm força +30% e preparação 30% mais curta.',
    },
    emblem: ['...#...', '...##..', '...###.', '...#...', '#######', '.#####.', '..###..'],
  },
  horda: {
    id: 'horda',
    name: 'Horda das Estepes',
    inspiration: 'Inspirada nos impérios nômades da Ásia Central.',
    summary: 'Avança rápido e vive do saque; constrói pouco e caro.',
    mods: { landSpeed: 1.5, prep: 0.75, buildCost: 1.3, income: 0.9 },
    modsText: ['Deslocamento por terra +50%', 'Preparação −25%', 'Obras +30% de custo', 'Renda −10%'],
    mechanic: {
      kind: 'passive', name: 'Saque',
      text: 'Cada território conquistado rende tesouro na hora, conforme a população dele.',
    },
    emblem: ['#.....#', '.#...#.', '..#+#..', '...#...', '..#+#..', '.#...#.', '#.....#'],
  },
  federacao: {
    id: 'federacao',
    name: 'Federação',
    inspiration: 'Inspirada em federações como os Estados Unidos e a Alemanha.',
    summary: 'Cresce sem perder estabilidade, e cada estado se defende sozinho.',
    mods: { sizePenalty: 0.4, admin: 0.85 },
    modsText: ['Perda de estabilidade por tamanho −60%', 'Custo administrativo −15%'],
    mechanic: {
      kind: 'passive', name: 'Milícias Estaduais',
      text: 'Todo território seu refaz sozinho a reserva local, até 35% do limite dele.',
    },
    emblem: ['#.#.#.#', '.......', '#.#+#.#', '.......', '#.#.#.#', '.......', '#######'],
  },
  fervor: {
    id: 'fervor',
    name: 'Regime do Fervor',
    inspiration: 'Inspirado em regimes de mobilização ideológica do século XX.',
    summary: 'Estabilidade alta vira defesa; territórios tomados aderem logo.',
    mods: { stabilityTarget: 8, income: 0.95, afterConquest: 22 },
    modsText: ['Estabilidade-alvo +8', 'Conquistas começam com +22 de estabilidade', 'Renda −5%'],
    mechanic: {
      kind: 'passive', name: 'Fervor',
      text: 'A defesa dos seus territórios cresce com a estabilidade deles: até +35% com estabilidade 100.',
    },
    emblem: ['...#...', '..#+#..', '..#+#..', '.#+++#.', '.#+++#.', '..###..', '.#####.'],
  },
  tecnocracia: {
    id: 'tecnocracia',
    name: 'Tecnocracia',
    inspiration: 'Inspirada em Estados guiados por planejamento técnico, como Singapura.',
    summary: 'Cada obra concluída deixa o Estado permanentemente melhor.',
    mods: { airSpeed: 1.5, buildTime: 0.75 },
    modsText: ['Deslocamento aéreo +50%', 'Obras 25% mais rápidas'],
    mechanic: {
      kind: 'passive', name: 'Inovação',
      text: 'Cada nível de construção concluído soma +1,5% de renda e +1% de regeneração de reserva, até +30%.',
    },
    emblem: ['.#.#.#.', '#######', '.#+++#.', '##+#+##', '.#+++#.', '#######', '.#.#.#.'],
  },
  autocracia: {
    id: 'autocracia',
    name: 'Autocracia',
    inspiration: 'Inspirada em ditaduras de partido único.',
    summary: 'Capital quase inexpugnável e ordem imposta quando a crise aperta.',
    mods: {},
    modsText: ['Capital com defesa +50%', 'Estabilidade nunca abaixo de 35'],
    mechanic: {
      kind: 'active', name: 'Lei Marcial', cooldownS: 150,
      text: 'Por 30 s: +20 de estabilidade em todos os territórios e defesa +25%, mas a renda cai pela metade.',
    },
    emblem: ['#######', '#.....#', '#.###.#', '#.#+#.#', '#.###.#', '#.....#', '#######'],
  },
  liga: {
    id: 'liga',
    name: 'Liga de Cidades',
    inspiration: 'Inspirada nas ligas de cidades-Estado gregas.',
    summary: 'Forte em conjunto: cada aliança soma renda e defesa.',
    mods: { maxAllies: 1, admin: 1.1 },
    modsText: ['+1 aliança simultânea', 'Custo administrativo +10%'],
    mechanic: {
      kind: 'passive', name: 'Liga',
      text: 'Cada aliança ativa dá +8% de renda e +8% de defesa (até três alianças).',
    },
    emblem: ['##...##', '#+#.#+#', '.#####.', '..#+#..', '.#####.', '#+#.#+#', '##...##'],
  },
  bem_estar: {
    id: 'bem_estar',
    name: 'Estado de Bem-Estar',
    inspiration: 'Inspirado no modelo nórdico de proteção social.',
    summary: 'População e estabilidade crescem; a crise pesa menos.',
    mods: { popGrowth: 1.5, stabilityTarget: 6, reserveCap: 0.85 },
    modsText: ['Crescimento populacional +50%', 'Estabilidade-alvo +6', 'Limite de reserva −15%'],
    mechanic: {
      kind: 'passive', name: 'Rede de Proteção',
      text: 'Tesouro negativo não derruba a estabilidade, e territórios em disputa perdem estabilidade pela metade.',
    },
    emblem: ['.##.##.', '#++#++#', '#+++++#', '.#+++#.', '..#+#..', '...#...', '.......'],
  },
  hegemonia: {
    id: 'hegemonia',
    name: 'Hegemonia Liberal',
    inspiration: 'Inspirada na influência econômica dos Estados Unidos no pós-guerra.',
    summary: 'Renda alta e mobilização barata; usa a economia como arma.',
    mods: { income: 1.1, buyReserve: 0.75 },
    modsText: ['Renda +10%', 'Mobilização paga −25%'],
    mechanic: {
      kind: 'active', name: 'Sanções', target: 'rival', cooldownS: 120,
      text: 'Por 45 s, uma facção rival tem renda −15% e rotas comerciais valendo metade.',
    },
    emblem: ['#.#.#.#', '#######', '#+#+#+#', '#######', '#+#+#+#', '#######', '#.....#'],
  },
  vanguarda: {
    id: 'vanguarda',
    name: 'Vanguarda Revolucionária',
    inspiration: 'Inspirada nos movimentos revolucionários do século XX.',
    summary: 'Ataca onde há descontentamento e cresce contra os maiores.',
    mods: { afterConquest: 10 },
    modsText: ['Conquistas começam com +10 de estabilidade'],
    mechanic: {
      kind: 'passive', name: 'Agitação',
      text: 'Força +40% contra territórios com estabilidade abaixo de 50 e +15% contra facções maiores que a sua.',
    },
    emblem: ['...#...', '..###..', '.#####.', '#######', '...#...', '...#...', '..###..'],
  },
  fortaleza: {
    id: 'fortaleza',
    name: 'Fortaleza Isolada',
    inspiration: 'Inspirada no isolamento do Japão Tokugawa.',
    summary: 'Difícil de atacar, pouco aberta ao comércio.',
    mods: { defense: 1.25, tradeSlots: -2, attack: 0.9 },
    modsText: ['Defesa +25%', '−2 rotas comerciais', 'Força de ataque −10%'],
    mechanic: {
      kind: 'active', name: 'Fechar Fronteiras', cooldownS: 150,
      text: 'Por 40 s, disputas contra você levam +8 s de preparação e têm força −20%.',
    },
    emblem: ['#.#.#.#', '#######', '#.....#', '#.#+#.#', '#.#+#.#', '#.....#', '#######'],
  },
  petroestado: {
    id: 'petroestado',
    name: 'Petroestado',
    inspiration: 'Inspirado nas economias exportadoras de petróleo do Golfo.',
    summary: 'Guarda dinheiro e vive dos rendimentos do fundo soberano.',
    mods: { buildCost: 1.15, stabilityTarget: -3 },
    modsText: ['Obras +15% de custo', 'Estabilidade-alvo −3'],
    mechanic: {
      kind: 'passive', name: 'Fundo Soberano',
      text: 'O tesouro rende 1,2% a cada 10 s (até 6 por segundo).',
    },
    emblem: ['...#...', '..#+#..', '.#+++#.', '.#+++#.', '#+++++#', '.#+++#.', '..###..'],
  },
};

export const POWER_IDS = Object.keys(POWERS) as PowerId[];

/** Valores das mecânicas, num só lugar para ajuste. */
export const POWER_RULES = {
  annex: { costPerDefense: 3.5, base: 20 },
  mobilize: { capShare: 0.5, maxFill: 1.5, stabilityLoss: 12 },
  zone: { income: 1.75, infraPerMin: 3, max: 3 },
  mercenaries: { amount: 60, price: 2.2 },
  landing: { attack: 1.3, prep: 0.7 },
  coastalIncome: 1.1,
  plunder: { base: 15, perSqrtPop: 25 },
  militia: { share: 0.35, perS: 0.2 },
  fervor: { maxDefense: 0.35 },
  innovation: { income: 0.015, regen: 0.01, maxLevels: 20 },
  autocracy: { capitalDefense: 1.5, stabilityFloor: 35 },
  martialLaw: { seconds: 30, stability: 20, defense: 1.25, income: 0.5 },
  league: { perAlliance: 0.08, maxAlliances: 3 },
  welfare: { disputeLoss: 0.5 },
  sanctions: { seconds: 45, income: 0.85, trade: 0.5 },
  agitation: { lowStability: 50, attack: 1.4, vsBigger: 1.15 },
  closeBorders: { seconds: 40, prepS: 8, attack: 0.8 },
  fund: { per10s: 0.012, maxPerS: 6 },
};

/** Três cartas distintas por assento, sorteadas com a semente da partida. */
export function dealCards(seed: number, seats: number, perSeat = 3): PowerId[][] {
  let a = seed | 0 || 1;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out: PowerId[][] = [];
  for (let s = 0; s < seats; s++) {
    const pool = [...POWER_IDS];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    out.push(pool.slice(0, perSeat));
  }
  return out;
}
