// Regras numéricas de Dominatus. Todos os valores são parâmetros de
// protótipo, ajustados por simulação (npm run sim) — não são verdade final.
// Unidades: tempo em segundos de jogo, taxas "por segundo", distâncias em
// unidades do mapa (cada mapa tem ~9–10 mil unidades de largura).

export const RULES = {
  tick: {
    /** duração de um tick de simulação */
    dt: 0.1,
  },

  start: {
    treasury: 320,
    reserve: 110,
    /** fração da capacidade populacional no início */
    popShare: 0.7,
    stability: 82,
    guard: 30,
  },

  economy: {
    /** renda-base por território (tesouro/s) */
    baseIncome: 0.9,
    /** renda por população: k * popM^exp */
    popIncomeK: 0.55,
    popIncomeExp: 0.6,
    /** índice econômico por grupo de renda do Natural Earth (1 = alta … 5 = baixa) */
    econIndexByIncome: [1.25, 1.12, 1.0, 0.92, 0.85],
    stabilityFloor: 0.35, // multiplicador da renda com estabilidade 0
    infraFloor: 0.8, // multiplicador com infraestrutura 0 (vai a 1.2 com 100)
    /** custo administrativo: k * n^exp (n = territórios) */
    adminK: 0.08,
    adminExp: 1.5,
    /** territórios "livres" de custo administrativo */
    adminFree: 3,
    /** com tesouro negativo: perda de estabilidade por segundo em todos os territórios */
    deficitStabilityLoss: 0.35,
  },

  population: {
    /** crescimento logístico por segundo */
    growth: 0.011,
    /** capacidade = popM do mapa × (fator de infraestrutura) */
    capInfraMin: 0.85,
    capInfraMax: 1.15,
    /** perda ao trocar de dono (antes da defesa urbana) */
    conquestLoss: 0.1,
  },

  stability: {
    target: 82,
    targetNeutral: 70,
    recovery: 0.45, // pontos por segundo em direção ao alvo
    afterConquest: 28,
    disputeLossPerS: 0.9, // no território disputado
    capitalBonus: 6,
    /** sobre-extensão: o alvo de estabilidade cai com o tamanho do domínio */
    sizeFree: 12,
    sizePenaltyPerTerritory: 0.15,
    sizePenaltyMax: 18,
  },

  infrastructure: {
    /** valor inicial por grupo de renda */
    startByIncome: [70, 58, 46, 36, 28],
    conquestLoss: 15,
    /** crescimento natural por minuto */
    naturalPerMin: 0.4,
    max: 100,
  },

  reserve: {
    baseCap: 140,
    capPerTerritory: 10,
    capPopK: 6, // × popM^0.5
    baseRegen: 0.8,
    regenPerTerritory: 0.18,
    regenPopK: 0.1, // × popM^0.5
    /** expoente da desaceleração perto do limite */
    nearCapExp: 1.5,
    /** prontidão: perda ao lançar (× comprometido/limite), mínimo e recuperação */
    readinessDrop: 0.28,
    readinessMin: 0.55,
    readinessRegen: 0.016,
    /** mobilização paga: tesouro por ponto de reserva, × (1 + buyFillK × ocupação²) */
    buyBase: 3,
    buyFillK: 2,
  },

  guard: {
    /** reserva local máxima por território: base + k × popM^0.5 */
    capBase: 25,
    capPopK: 12,
    /** resistência própria do território: (base + k × popM^0.55) × (0,5 + 0,5 × estabilidade) */
    localBase: 6,
    localPopK: 4,
    /** guarda dos territórios neutros */
    neutralBase: 8,
    neutralPopK: 7,
    neutralRegenPerS: 0.25,
  },

  dispute: {
    maxActivePerPlayer: 3,
    /** duração-base de uma disputa equilibrada */
    baseDurationS: 11,
    minDurationS: 4,
    /** custo em tesouro: base + k × reserva comprometida */
    launchCostBase: 8,
    launchCostK: 0.3,
    minCommit: 5,
    /** bônus de fronteira extensa: setores com mais de X km */
    longFrontKm: 420,
    longFrontBonus: 0.08,
    /** recarga depois de uma derrota contra o mesmo alvo */
    failCooldownS: 25,
    /** ao cancelar uma disputa ativa, fração do restante que volta */
    retreatReturn: 0.6,
    /** depois da vitória: fração do restante que vira reserva local (até o limite) */
    occupationShare: 0.35,
    /** fração da reserva comprometida que volta se a disputa for cancelada na preparação */
    prepCancelReturn: 1.0,
    /** risco: razão força/resistência */
    riskLowRatio: 1.6,
    riskMediumRatio: 1.15,
    /** resposta automática padrão de facções humanas (fração da reserva livre) */
    defaultAutoDefense: 0.25,
    /** a resposta automática cobre o déficit estimado × este fator */
    autoDefenseCover: 1.25,
    /** investir em estabilidade durante uma disputa: resistência por ponto de tesouro */
    stabilityInvestK: 0.12,
    /** teto dessa resistência comprada, em frações da reserva local máxima do território */
    stabilityInvestCap: 0.6,
  },

  mobility: {
    /** velocidades em larguras de mapa por minuto */
    landSpeed: 1.0,
    seaSpeed: 1.25,
    airSpeed: 3.2,
    /** preparação mínima de qualquer disputa */
    minPrepS: 2,
    /** custo de transferência de reserva: tesouro por ponto */
    transferCostK: 0.06,
    /** custo de envio de fundos: fração perdida no caminho */
    fundsOverhead: 0.05,
    /** fundos que chegam a um território viram estabilidade e infraestrutura */
    fundsPerStability: 6, // tesouro por ponto de estabilidade
    fundsPerInfra: 14, // tesouro por ponto de infraestrutura
    /** transferência interrompida: fração que retorna */
    blockedReturn: 0.75,
    /** limite de transferências em andamento por facção */
    maxActive: 6,
  },

  trade: {
    baseValue: 0.5, // tesouro/s por rota
    /** valor extra por distância (por 1000 unidades de mapa) */
    perThousandUnits: 0.35,
    maxValue: 2.6,
    upkeep: 0.15,
    allyBonus: 0.15,
    /** limite de rotas por facção (além das vagas dos centros comerciais) */
    maxPerPlayer: 8,
  },

  diplomacy: {
    proposalTtlS: 30,
    /** espera para repetir uma proposta recusada ou ignorada */
    refuseCooldownS: 90,
    /** bots não fazem propostas antes disso (s de partida) */
    botFirstProposalS: 60,
    /** máximo de alianças simultâneas por tamanho do mapa (territórios jogáveis) */
    maxAlliesSmall: 1, // até 80 territórios
    maxAlliesLarge: 2,
    /** janela de saída depois de encerrar uma aliança: sem disputas entre os dois */
    exitWindowS: 40,
    breakReputation: -25,
    breakCooldownS: 90,
    napDurationsS: [120, 240],
    truceNapS: 60,
    truceReturn: 0.8,
    /** transferência de tesouro entre aliados */
    fundsTransferMaxShare: 0.3,
    fundsTransferCooldownS: 30,
    fundsTransferWindowS: 300,
    fundsTransferWindowMax: 1200,
    /** apoio em disputas: no máximo esta fração da reserva livre por envio */
    supportMaxShare: 0.5,
    reputationRecoveryPerMin: 2,
  },

  victory: {
    /** segundos mantendo a meta de domínio para vencer */
    holdS: 20,
    scoreWeights: { territory: 1.0, economy: 0.35, stability: 0.15, population: 0.2 },
  },

  events: {
    keep: 400,
  },
};

export type Rules = typeof RULES;

// Pré-ajustes de partida por tamanho de mapa.
export interface MatchPreset {
  bots: number;
  timeLimitMin: number;
}

export function presetForMap(playable: number): MatchPreset {
  if (playable >= 1000) return { bots: 11, timeLimitMin: 45 };
  if (playable >= 200) return { bots: 9, timeLimitMin: 25 };
  if (playable >= 100) return { bots: 7, timeLimitMin: 20 };
  if (playable >= 60) return { bots: 5, timeLimitMin: 18 };
  return { bots: 4, timeLimitMin: 15 };
}
