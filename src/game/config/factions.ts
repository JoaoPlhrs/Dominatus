// Facções: cores com nomes de pedras usadas em mosaicos romanos e um padrão
// próprio para cada uma (a posse nunca depende só da cor).

export type PatternId = 'liso' | 'listras' | 'pontos' | 'xadrez' | 'diagonal' | 'escamas' | 'losangos' | 'ondas' | 'cruzes' | 'tramas' | 'anel' | 'degraus';

export interface FactionStyle {
  stone: string; // nome da pedra
  fill: string;
  ink: string; // tom escuro da mesma família, para contornos e texto
  pattern: PatternId;
}

export const FACTION_STYLES: FactionStyle[] = [
  { stone: 'Rosso antico', fill: '#9E2F25', ink: '#4E1712', pattern: 'liso' },
  { stone: 'Verde antico', fill: '#2F6B4F', ink: '#143326', pattern: 'listras' },
  { stone: 'Giallo antico', fill: '#D1A23B', ink: '#6B4F12', pattern: 'pontos' },
  { stone: 'Lápis-lazúli', fill: '#2C4C8C', ink: '#14244A', pattern: 'diagonal' },
  { stone: 'Pórfiro', fill: '#6E2A43', ink: '#35121F', pattern: 'xadrez' },
  { stone: 'Ocre', fill: '#C0652A', ink: '#5E2E10', pattern: 'escamas' },
  { stone: 'Serpentina', fill: '#2D7C7A', ink: '#123B3A', pattern: 'losangos' },
  { stone: 'Rosa portasanta', fill: '#C77F87', ink: '#6A3940', pattern: 'ondas' },
  { stone: 'Africano', fill: '#5E4636', ink: '#2B1F17', pattern: 'cruzes' },
  { stone: 'Bigio', fill: '#6F7477', ink: '#323638', pattern: 'tramas' },
  { stone: 'Ametista', fill: '#6B4E8F', ink: '#322347', pattern: 'anel' },
  { stone: 'Esmeralda', fill: '#5E9C3B', ink: '#2B4A19', pattern: 'degraus' },
];

// Nomes de facções fictícias. Cada uma leva o nome da pedra que a representa
// num registro de "casa" ou "liga", sem referência a Estados reais.
export const FACTION_NAMES: string[] = [
  'Casa Rubra',
  'Liga Verde',
  'Casa do Ouro Velho',
  'Ordem Azul',
  'Casa Púrpura',
  'Liga Ocre',
  'Companhia Serpentina',
  'Casa da Rosa',
  'Liga Parda',
  'Ordem Cinzenta',
  'Casa Violeta',
  'Liga Esmeralda',
];
