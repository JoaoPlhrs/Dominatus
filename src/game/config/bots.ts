// Perfis e dificuldades dos bots. A dificuldade muda ritmo de decisão,
// planejamento e tolerância a risco — nunca dá recursos extras.

export type BotProfileId = 'expansivo' | 'economico' | 'defensivo' | 'diplomatico' | 'competitivo';
export type Difficulty = 'facil' | 'normal' | 'dificil';

export interface BotProfile {
  id: BotProfileId;
  label: string;
  /** pesos de prioridade (0–1) */
  expand: number;
  build: number;
  defend: number;
  diplomacy: number;
  /** fração da reserva livre que aceita comprometer numa disputa */
  commitShare: number;
  /** razão força/resistência mínima para atacar */
  minRatio: number;
  /** resposta automática de defesa */
  autoDefense: number;
  /** preferência por atacar jogadores (vs. neutros) */
  aggression: number;
  /** construções preferidas, em ordem */
  buildPrefs: Array<'urban_center' | 'commercial_hub' | 'city_defense' | 'land_base' | 'naval_base' | 'air_base'>;
}

export const BOT_PROFILES: Record<BotProfileId, BotProfile> = {
  expansivo: {
    id: 'expansivo', label: 'Expansivo', expand: 1.0, build: 0.45, defend: 0.4, diplomacy: 0.3,
    commitShare: 0.7, minRatio: 1.25, autoDefense: 0.25, aggression: 0.55,
    buildPrefs: ['land_base', 'urban_center', 'commercial_hub', 'naval_base', 'city_defense', 'air_base'],
  },
  economico: {
    id: 'economico', label: 'Econômico', expand: 0.6, build: 1.0, defend: 0.5, diplomacy: 0.5,
    commitShare: 0.5, minRatio: 1.45, autoDefense: 0.3, aggression: 0.25,
    buildPrefs: ['commercial_hub', 'urban_center', 'naval_base', 'city_defense', 'land_base', 'air_base'],
  },
  defensivo: {
    id: 'defensivo', label: 'Defensivo', expand: 0.55, build: 0.7, defend: 1.0, diplomacy: 0.5,
    commitShare: 0.45, minRatio: 1.6, autoDefense: 0.45, aggression: 0.2,
    buildPrefs: ['city_defense', 'urban_center', 'land_base', 'commercial_hub', 'naval_base', 'air_base'],
  },
  diplomatico: {
    id: 'diplomatico', label: 'Diplomático', expand: 0.6, build: 0.7, defend: 0.6, diplomacy: 1.0,
    commitShare: 0.5, minRatio: 1.4, autoDefense: 0.3, aggression: 0.2,
    buildPrefs: ['commercial_hub', 'naval_base', 'urban_center', 'city_defense', 'land_base', 'air_base'],
  },
  competitivo: {
    id: 'competitivo', label: 'Competitivo', expand: 0.85, build: 0.75, defend: 0.6, diplomacy: 0.4,
    commitShare: 0.6, minRatio: 1.3, autoDefense: 0.3, aggression: 0.6,
    buildPrefs: ['urban_center', 'land_base', 'commercial_hub', 'city_defense', 'air_base', 'naval_base'],
  },
};

export const BOT_PROFILE_IDS = Object.keys(BOT_PROFILES) as BotProfileId[];

export interface DifficultyRule {
  label: string;
  /** intervalo entre decisões (s) */
  thinkS: number;
  /** quantas ações por decisão */
  actions: number;
  /** soma à razão mínima para atacar (mais cauteloso = maior) */
  riskOffset: number;
  /** chance de responder a uma disputa contra si */
  defendChance: number;
  /** atraso antes de notar uma disputa (s) */
  reactionS: number;
  /** quantos alvos considera por decisão */
  lookahead: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyRule> = {
  facil: { label: 'Fácil', thinkS: 4.0, actions: 1, riskOffset: 0.35, defendChance: 0.45, reactionS: 5, lookahead: 4 },
  normal: { label: 'Normal', thinkS: 2.4, actions: 2, riskOffset: 0.1, defendChance: 0.8, reactionS: 2.5, lookahead: 10 },
  dificil: { label: 'Difícil', thinkS: 1.4, actions: 3, riskOffset: 0, defendChance: 1, reactionS: 1, lookahead: 24 },
};
