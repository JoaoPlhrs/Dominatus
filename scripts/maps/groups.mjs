// Agrupamentos de subdivisões (admin-1 do Natural Earth) em regiões de jogo.
// Usado pelo mapa-múndi para dividir países muito grandes em zonas jogáveis.
// Cada grupo lista códigos ISO 3166-2 (campo `iso_3166_2` do Natural Earth).
// `pop` é a fração aproximada da população do país naquela região (0..1),
// usada só para semear os valores abstratos de jogo.

export const WORLD_GROUPS = {
  USA: [
    { id: 'NE', name: 'Nova Inglaterra', pop: 0.045, codes: ['US-ME', 'US-NH', 'US-VT', 'US-MA', 'US-RI', 'US-CT'] },
    { id: 'MA', name: 'Atlântico Médio', pop: 0.14, codes: ['US-NY', 'US-NJ', 'US-PA', 'US-DE', 'US-MD', 'US-DC'] },
    { id: 'GL', name: 'Grandes Lagos', pop: 0.14, codes: ['US-MI', 'US-OH', 'US-IN', 'US-IL', 'US-WI'] },
    { id: 'PN', name: 'Planícies do Norte', pop: 0.065, codes: ['US-MN', 'US-ND', 'US-SD', 'US-NE', 'US-IA', 'US-KS', 'US-MO'] },
    { id: 'SE', name: 'Sudeste Americano', pop: 0.25, codes: ['US-VA', 'US-WV', 'US-KY', 'US-TN', 'US-NC', 'US-SC', 'US-GA', 'US-FL', 'US-AL', 'US-MS'] },
    { id: 'TX', name: 'Texas e Golfo', pop: 0.13, codes: ['US-TX', 'US-OK', 'US-AR', 'US-LA'] },
    { id: 'RM', name: 'Montanhas Rochosas', pop: 0.035, codes: ['US-MT', 'US-ID', 'US-WY', 'US-CO', 'US-UT'] },
    { id: 'SW', name: 'Sudoeste Americano', pop: 0.04, codes: ['US-AZ', 'US-NM', 'US-NV'] },
    { id: 'PC', name: 'Costa do Pacífico', pop: 0.155, codes: ['US-WA', 'US-OR', 'US-CA'] },
    { id: 'AK', name: 'Alasca', pop: 0.002, codes: ['US-AK'] },
    { id: 'HI', name: 'Havaí', pop: 0.004, codes: ['US-HI'] },
  ],
  CAN: [
    { id: 'BC', name: 'Colúmbia Britânica', pop: 0.14, codes: ['CA-BC'] },
    { id: 'PR', name: 'Pradarias', pop: 0.18, codes: ['CA-AB', 'CA-SK', 'CA-MB'] },
    { id: 'ON', name: 'Ontário', pop: 0.39, codes: ['CA-ON'] },
    { id: 'QC', name: 'Quebec', pop: 0.22, codes: ['CA-QC'] },
    { id: 'AT', name: 'Canadá Atlântico', pop: 0.065, codes: ['CA-NB', 'CA-NS', 'CA-PE', 'CA-NL'] },
    { id: 'NO', name: 'Territórios do Norte', pop: 0.004, codes: ['CA-YT', 'CA-NT', 'CA-NU'] },
  ],
  BRA: [
    { id: 'N', name: 'Norte', pop: 0.09, codes: ['BR-AM', 'BR-PA', 'BR-AC', 'BR-RO', 'BR-RR', 'BR-AP', 'BR-TO'] },
    { id: 'NE', name: 'Nordeste', pop: 0.27, codes: ['BR-MA', 'BR-PI', 'BR-CE', 'BR-RN', 'BR-PB', 'BR-PE', 'BR-AL', 'BR-SE', 'BR-BA'] },
    { id: 'CO', name: 'Centro-Oeste', pop: 0.08, codes: ['BR-MT', 'BR-MS', 'BR-GO', 'BR-DF'] },
    { id: 'SE', name: 'Sudeste', pop: 0.42, codes: ['BR-SP', 'BR-RJ', 'BR-MG', 'BR-ES'] },
    { id: 'S', name: 'Sul', pop: 0.14, codes: ['BR-PR', 'BR-SC', 'BR-RS'] },
  ],
  RUS: [
    { id: 'CE', name: 'Rússia Central', pop: 0.27, codes: ['RU-SMO', 'RU-BRY', 'RU-KRS', 'RU-BEL', 'RU-VOR', 'RU-LIP', 'RU-TAM', 'RU-ORL', 'RU-KLU', 'RU-KOS', 'RU-YAR', 'RU-VLA', 'RU-RYA', 'RU-IVA', 'RU-TUL', 'RU-TVE', 'RU-MOW', 'RU-MOS'] },
    { id: 'NW', name: 'Noroeste Russo', pop: 0.09, codes: ['RU-PSK', 'RU-MUR', 'RU-KR', 'RU-LEN', 'RU-SPE', 'RU-NGR', 'RU-VLG', 'RU-ARK', 'RU-NEN', 'RU-KO', 'RU-KGD'] },
    { id: 'SO', name: 'Sul da Rússia', pop: 0.18, codes: ['RU-KDA', 'RU-KC', 'RU-KB', 'RU-SE', 'RU-IN', 'RU-CE', 'RU-DA', 'RU-ROS', 'RU-AST', 'RU-VGG', 'RU-KL', 'RU-STA', 'RU-AD'] },
    { id: 'VO', name: 'Volga', pop: 0.2, codes: ['RU-ORE', 'RU-SAR', 'RU-BA', 'RU-TA', 'RU-ULY', 'RU-PNZ', 'RU-MO', 'RU-NIZ', 'RU-CU', 'RU-ME', 'RU-KIR', 'RU-UD', 'RU-PER', 'RU-SAM'] },
    { id: 'UR', name: 'Urais', pop: 0.085, codes: ['RU-TYU', 'RU-KGN', 'RU-CHE', 'RU-YAN', 'RU-SVE', 'RU-KHM', 'RU-X01~'] },
    { id: 'SW', name: 'Sibéria Ocidental', pop: 0.07, codes: ['RU-OMS', 'RU-NVS', 'RU-TOM', 'RU-KEM', 'RU-ALT', 'RU-AL'] },
    { id: 'SE', name: 'Sibéria Oriental', pop: 0.05, codes: ['RU-KYA', 'RU-TY', 'RU-KK', 'RU-IRK', 'RU-BU', 'RU-ZAB'] },
    { id: 'YA', name: 'Iacútia', pop: 0.007, codes: ['RU-SA'] },
    { id: 'PA', name: 'Pacífico Russo', pop: 0.04, codes: ['RU-AMU', 'RU-YEV', 'RU-KHA', 'RU-PRI', 'RU-SAK'] },
    { id: 'KA', name: 'Kamchatka e Chukotka', pop: 0.003, codes: ['RU-MAG', 'RU-CHU', 'RU-KAM'] },
  ],
  CHN: [
    { id: 'NE', name: 'Nordeste da China', pop: 0.07, codes: ['CN-HL', 'CN-JL', 'CN-LN'] },
    { id: 'N', name: 'Norte da China', pop: 0.12, codes: ['CN-BJ', 'CN-TJ', 'CN-HE', 'CN-SX', 'CN-NM'] },
    { id: 'E', name: 'Leste da China', pop: 0.3, codes: ['CN-SH', 'CN-JS', 'CN-ZJ', 'CN-AH', 'CN-FJ', 'CN-JX', 'CN-SD'] },
    { id: 'C', name: 'Centro-Sul da China', pop: 0.28, codes: ['CN-HA', 'CN-HB', 'CN-HN', 'CN-GD', 'CN-GX', 'CN-HI'] },
    { id: 'SW', name: 'Sudoeste da China', pop: 0.14, codes: ['CN-SC', 'CN-CQ', 'CN-GZ', 'CN-YN'] },
    { id: 'TB', name: 'Tibete', pop: 0.0026, codes: ['CN-XZ'] },
    { id: 'NW', name: 'Noroeste da China', pop: 0.07, codes: ['CN-SN', 'CN-GS', 'CN-NX', 'CN-QH'] },
    { id: 'XJ', name: 'Xinjiang', pop: 0.018, codes: ['CN-XJ'] },
  ],
  IND: [
    { id: 'N', name: 'Norte da Índia', pop: 0.09, codes: ['IN-JK', 'IN-LA', 'IN-HP', 'IN-PB', 'IN-CH', 'IN-HR', 'IN-DL', 'IN-UT'] },
    { id: 'C', name: 'Índia Central', pop: 0.3, codes: ['IN-RJ', 'IN-UP', 'IN-MP', 'IN-CT'] },
    { id: 'E', name: 'Leste da Índia', pop: 0.24, codes: ['IN-BR', 'IN-JH', 'IN-WB', 'IN-OR', 'IN-SK'] },
    { id: 'NE', name: 'Nordeste da Índia', pop: 0.04, codes: ['IN-AR', 'IN-AS', 'IN-NL', 'IN-MN', 'IN-MZ', 'IN-TR', 'IN-ML'] },
    { id: 'W', name: 'Oeste da Índia', pop: 0.15, codes: ['IN-GJ', 'IN-MH', 'IN-GA', 'IN-DH'] },
    { id: 'S', name: 'Sul da Índia', pop: 0.18, codes: ['IN-AP', 'IN-TG', 'IN-KA', 'IN-KL', 'IN-TN', 'IN-PY', 'IN-LD', 'IN-AN'] },
  ],
  AUS: [
    { id: 'WA', name: 'Austrália Ocidental', pop: 0.105, codes: ['AU-WA'] },
    { id: 'NT', name: 'Território do Norte', pop: 0.01, codes: ['AU-NT'] },
    { id: 'SA', name: 'Austrália Meridional', pop: 0.07, codes: ['AU-SA'] },
    { id: 'QL', name: 'Queensland', pop: 0.2, codes: ['AU-QLD'] },
    { id: 'NS', name: 'Nova Gales do Sul', pop: 0.33, codes: ['AU-NSW', 'AU-ACT', 'AU-X02~'] },
    { id: 'VI', name: 'Vitória', pop: 0.26, codes: ['AU-VIC'] },
    { id: 'TA', name: 'Tasmânia', pop: 0.02, codes: ['AU-TAS'] },
  ],
  IDN: [
    { id: 'SU', name: 'Sumatra', pop: 0.22, codes: ['ID-AC', 'ID-SU', 'ID-SB', 'ID-RI', 'ID-KR', 'ID-JA', 'ID-SS', 'ID-BE', 'ID-LA', 'ID-BB'] },
    { id: 'JW', name: 'Java', pop: 0.56, codes: ['ID-JK', 'ID-BT', 'ID-JB', 'ID-JT', 'ID-YO', 'ID-JI'] },
    { id: 'KA', name: 'Bornéu Indonésio', pop: 0.06, codes: ['ID-KB', 'ID-KT', 'ID-KS', 'ID-KI'] },
    { id: 'SL', name: 'Celebes', pop: 0.07, codes: ['ID-SN', 'ID-SG', 'ID-ST', 'ID-GO', 'ID-SA', 'ID-SR'] },
    { id: 'NT', name: 'Pequenas Ilhas da Sonda', pop: 0.055, codes: ['ID-BA', 'ID-NB', 'ID-NT'] },
    { id: 'MA', name: 'Molucas', pop: 0.012, codes: ['ID-MA', 'ID-MU'] },
    { id: 'PA', name: 'Nova Guiné Ocidental', pop: 0.016, codes: ['ID-PA', 'ID-PB'] },
  ],
  KAZ: [
    { id: 'W', name: 'Cazaquistão Ocidental', pop: 0.16, codes: ['KZ-MAN', 'KZ-AKT', 'KZ-ZAP', 'KZ-ATY'] },
    { id: 'N', name: 'Cazaquistão Setentrional', pop: 0.34, codes: ['KZ-SEV', 'KZ-KUS', 'KZ-PAV', 'KZ-AKM', 'KZ-KAR', 'KZ-AST'] },
    { id: 'S', name: 'Cazaquistão Meridional', pop: 0.5, codes: ['KZ-VOS', 'KZ-ALA', 'KZ-ZHA', 'KZ-YUZ', 'KZ-KZY'] },
  ],
  ARG: [
    { id: 'PA', name: 'Pampa', pop: 0.66, codes: ['AR-B', 'AR-C', 'AR-S', 'AR-L', 'AR-X', 'AR-D'] },
    { id: 'NO', name: 'Noroeste e Cuyo', pop: 0.18, codes: ['AR-A', 'AR-Y', 'AR-K', 'AR-F', 'AR-J', 'AR-M', 'AR-T', 'AR-G'] },
    { id: 'NE', name: 'Litoral e Chaco', pop: 0.1, codes: ['AR-P', 'AR-N', 'AR-H', 'AR-W', 'AR-E'] },
    { id: 'PT', name: 'Patagônia', pop: 0.06, codes: ['AR-Q', 'AR-U', 'AR-R', 'AR-Z', 'AR-V'] },
  ],
  MEX: [
    { id: 'N', name: 'Norte do México', pop: 0.25, codes: ['MX-SON', 'MX-BCN', 'MX-BCS', 'MX-CHH', 'MX-COA', 'MX-NLE', 'MX-TAM', 'MX-SIN', 'MX-DUR'] },
    { id: 'C', name: 'Centro do México', pop: 0.6, codes: ['MX-ZAC', 'MX-SLP', 'MX-AGU', 'MX-JAL', 'MX-NAY', 'MX-COL', 'MX-MIC', 'MX-GUA', 'MX-QUE', 'MX-HID', 'MX-MEX', 'MX-DIF', 'MX-MOR', 'MX-TLA', 'MX-PUE', 'MX-VER', 'MX-GRO', 'MX-X01~'] },
    { id: 'S', name: 'Sul e Iucatã', pop: 0.15, codes: ['MX-OAX', 'MX-CHP', 'MX-TAB', 'MX-CAM', 'MX-YUC', 'MX-ROO'] },
  ],
  MYS: [
    { id: 'PE', name: 'Malásia Peninsular', pop: 0.8, codes: ['MY-09', 'MY-02', 'MY-03', 'MY-08', 'MY-07', 'MY-10', 'MY-05', 'MY-04', 'MY-01', 'MY-06', 'MY-11', 'MY-14', 'MY-16'] },
    { id: 'BO', name: 'Bornéu Malaio', pop: 0.2, codes: ['MY-12', 'MY-13', 'MY-15'] },
  ],
};

// Nomes curtos em português para países cujo NAME_PT do Natural Earth é longo
// ou soa formal demais num rótulo de mapa.
export const COUNTRY_NAME_OVERRIDES = {
  USA: 'Estados Unidos',
  GBR: 'Reino Unido',
  RUS: 'Rússia',
  COD: 'RD do Congo',
  COG: 'Congo',
  CAF: 'Rep. Centro-Africana',
  BIH: 'Bósnia',
  MKD: 'Macedônia do Norte',
  CZE: 'Tchéquia',
  DOM: 'República Dominicana',
  ARE: 'Emirados Árabes',
  PNG: 'Papua-Nova Guiné',
  SLB: 'Ilhas Salomão',
  TTO: 'Trinidad e Tobago',
  GNQ: 'Guiné Equatorial',
  CIV: 'Costa do Marfim',
  SAH: 'Saara Ocidental',
  PSX: 'Palestina',
  KOS: 'Kosovo',
  SOL: 'Somalilândia',
  CYN: 'Chipre do Norte',
  TWN: 'Taiwan',
  PRK: 'Coreia do Norte',
  KOR: 'Coreia do Sul',
  LAO: 'Laos',
  VNM: 'Vietnã',
  IRN: 'Irã',
  SYR: 'Síria',
  MDA: 'Moldávia',
  TZA: 'Tanzânia',
  BOL: 'Bolívia',
  VEN: 'Venezuela',
  FLK: 'Ilhas Falkland (Malvinas)',
  GRL: 'Groenlândia',
  ATF: 'Terras Austrais',
  NCL: 'Nova Caledônia',
  PRI: 'Porto Rico',
  BRN: 'Brunei',
  SWZ: 'Essuatíni',
  TLS: 'Timor-Leste',
  SSD: 'Sudão do Sul',
  MMR: 'Mianmar',
};

// Partes distantes (ilhas/exclaves) que viram território próprio recebem o
// nome da subdivisão admin-1 de maior área. Estes ajustes deixam o nome legível.
export const FAR_PART_NAMES = {
  'Guyane française': 'Guiana Francesa',
  Kaliningrad: 'Kaliningrado',
  Svalbard: 'Svalbard',
  'Canary Is.': 'Canárias',
  'Las Palmas': 'Canárias',
  'Santa Cruz de Tenerife': 'Canárias',
  Galápagos: 'Galápagos',
  Okinawa: 'Okinawa',
  'Andaman and Nicobar': 'Andamão e Nicobar',
  Sardegna: 'Sardenha',
  Hawaii: 'Havaí',
  Corse: 'Córsega',
  Sicily: 'Sicília',
};

// Países cujas subdivisões admin-1 são muito finas (departamentos, condados,
// distritos) ou cujo agrupamento natural é por ilha/região histórica: nos
// mapas regionais, partem destas regiões, com nomes em português.
// Chave = campo `region` do Natural Earth; '' = sem região; '*' = qualquer outra.
export const REGION_UNITS = {
  FRA: {
    'Hauts-de-France': 'Altos da França', 'Grand Est': 'Grande Leste', "Provence-Alpes-Côte-d'Azur": 'Provença',
    'Auvergne-Rhône-Alpes': 'Auvérnia-Ródano-Alpes', 'Nouvelle-Aquitaine': 'Nova Aquitânia', Occitanie: 'Occitânia',
    'Bourgogne-Franche-Comté': 'Borgonha-Franco-Condado', 'Pays de la Loire': 'País do Loire', Bretagne: 'Bretanha',
    Normandie: 'Normandia', Corse: 'Córsega', 'Centre-Val de Loire': 'Centro-Vale do Loire', 'Île-de-France': 'Ilha de França',
    'Guyane française': 'Guiana Francesa', Martinique: 'Martinica', Guadeloupe: 'Guadalupe', 'Réunion': 'Reunião', Mayotte: 'Maiote',
  },
  ESP: {
    Ceuta: 'Ceuta', Melilla: 'Melilla', 'Foral de Navarra': 'Navarra', 'País Vasco': 'País Basco', 'Aragón': 'Aragão',
    'Cataluña': 'Catalunha', Extremadura: 'Estremadura', 'Andalucía': 'Andaluzia', Galicia: 'Galiza', 'Castilla y León': 'Castela e Leão',
    Valenciana: 'Valência', Murcia: 'Múrcia', Asturias: 'Astúrias', Cantabria: 'Cantábria', 'Canary Is.': 'Canárias',
    'Islas Baleares': 'Baleares', 'La Rioja': 'La Rioja', 'Castilla-La Mancha': 'Castela-La Mancha', Madrid: 'Madri',
  },
  ITA: {
    "Valle d'Aosta": 'Vale de Aosta', Piemonte: 'Piemonte', Lombardia: 'Lombardia', 'Trentino-Alto Adige': 'Trentino',
    Liguria: 'Ligúria', 'Emilia-Romagna': 'Emília-Romanha', Marche: 'Marcas', Veneto: 'Vêneto', 'Friuli-Venezia Giulia': 'Friul',
    Abruzzo: 'Abruzos', Molise: 'Molise', Apulia: 'Apúlia', Basilicata: 'Basilicata', Calabria: 'Calábria', Campania: 'Campânia',
    Lazio: 'Lácio', Toscana: 'Toscana', Sicily: 'Sicília', Sardegna: 'Sardenha', Umbria: 'Úmbria',
  },
  GBR: {
    'Highlands and Islands': 'Escócia', Eastern: 'Escócia', 'North Eastern': 'Escócia', 'South Western': 'Escócia',
    'Northern Ireland': 'Irlanda do Norte', 'West Wales and the Valleys': 'País de Gales', 'East Wales': 'País de Gales',
    'North West': 'Norte da Inglaterra', 'North East': 'Norte da Inglaterra', 'Yorkshire and the Humber': 'Norte da Inglaterra',
    '*': 'Sul da Inglaterra',
  },
  JPN: {
    Hokkaido: 'Hokkaido', Tohoku: 'Honshu Oriental', Kanto: 'Honshu Oriental', Chubu: 'Honshu Ocidental', Kinki: 'Honshu Ocidental',
    Chugoku: 'Honshu Ocidental', Shikoku: 'Shikoku', Kyushu: 'Kyushu', '': 'Kyushu', Okinawa: 'Okinawa',
  },
  NZL: { 'North Island': 'Ilha do Norte', 'South Island': 'Ilha do Sul', '*': 'Ilhas Remotas' },
  AZE: { 'Naxçıvan Autonomous Republic': 'Naquichevão', '*': 'Azerbaijão' },
  GRL: { '*': 'Groenlândia' },
  PHL: {
    'Ilocos (Region I)': 'Luzon do Norte', 'Cagayan Valley (Region II)': 'Luzon do Norte',
    'Cordillera Administrative Region (CAR)': 'Luzon do Norte', 'Central Luzon (Region III)': 'Luzon Central',
    'CALABARZON (Region IV-A)': 'Luzon do Sul', 'National Capital Region': 'Luzon Central', 'Bicol (Region V)': 'Bicol',
    'MIMAROPA (Region IV-B)': 'Mindoro e Palauã', 'Western Visayas (Region VI)': 'Visayas Ocidentais',
    'Central Visayas (Region VII)': 'Visayas Centrais', 'Eastern Visayas (Region VIII)': 'Visayas Orientais',
    'Zamboanga Peninsula (Region IX)': 'Mindanao Ocidental', 'Northern Mindanao (Region X)': 'Mindanao Ocidental',
    'Autonomous Region in Muslim Mindanao (ARMM)': 'Mindanao Ocidental', 'Davao (Region XI)': 'Mindanao Oriental',
    'SOCCSKSARGEN (Region XII)': 'Mindanao Oriental', 'Dinagat Islands (Region XIII)': 'Mindanao Oriental',
  },
};

// Traduções de nomes que chegam em inglês, na forma longa ou em exônimos
// pouco usados no Brasil.
export const NAME_TRANSLATIONS = {
  'North Island': 'Ilha do Norte', 'South Island': 'Ilha do Sul', 'Northern Ireland': 'Irlanda do Norte',
  Iraq: 'Iraque', Sicily: 'Sicília', Sardegna: 'Sardenha', Corse: 'Córsega',
  Northern: 'Norte', Southern: 'Sul', Eastern: 'Leste', Western: 'Oeste', 'North Western': 'Noroeste', 'North-Western': 'Noroeste',
  'South Western': 'Sudoeste', 'North Eastern': 'Nordeste', 'South Eastern': 'Sudeste', 'Upper Nile': 'Alto Nilo',
  'Bahr al Ghazal': 'Bahr el Ghazal', Equatoria: 'Equatória', Highland: 'Terras Altas', Coast: 'Costa',
  'Guizé': 'Gizé', 'Sujuão': 'Sichuan', 'Andra Pradexe': 'Andhra Pradesh', Carnataca: 'Karnataka', Ladaque: 'Ladakh',
  Orissa: 'Odisha', 'Coração Razavi': 'Khorasan Razavi', 'Coração do Sul': 'Khorasan do Sul', 'Coração do Norte': 'Khorasan do Norte',
  'Ispaão': 'Isfahan', 'Al Hudud ash Shamaliyah': 'Fronteira Norte', 'Ar Riyad': 'Riade', 'Al Madinah': 'Medina',
  'Ash Sharqiyah': 'Província Oriental', Tombouctou: 'Tombuctu', 'Madre de Deus': 'Madre de Dios',
  'Coahuila de Zaragoza': 'Coahuila', Chernigov: 'Chernihiv', 'Nações': 'Povos do Sul', 'Rep. Dominicana': 'República Dominicana',
  'Divisão do Norte': 'Vanua Levu', 'Divisão do Oeste': 'Viti Levu', 'Divisão Central': 'Viti Levu', 'Divisão do Leste': 'Lau',
  'Ilhas Malvinas': 'Ilhas Falkland (Malvinas)', Malvinas: 'Ilhas Falkland (Malvinas)', Quebeque: 'Quebec',
};

// Grafia do português do Brasil para nomes que o Natural Earth traz na
// forma europeia.
const PT_BR_WORDS = {
  'Irão': 'Irã', 'Iémen': 'Iêmen', 'Zimbabué': 'Zimbábue', Benim: 'Benin', 'Gronelândia': 'Groenlândia', 'Mónaco': 'Mônaco',
  'Usbequistão': 'Uzbequistão', Myanmar: 'Mianmar', Tchade: 'Chade', Moscovo: 'Moscou', Vietname: 'Vietnã',
  'Madagáscar': 'Madagascar', 'Maurícia': 'Maurício', 'Chéquia': 'Tchéquia', 'Sara Ocidental': 'Saara Ocidental',
  'Ilhas Caimão': 'Ilhas Cayman', 'Ilhas Feroe': 'Ilhas Faroé', 'República Turca do Chipre do Norte': 'Chipre do Norte',
};
export function ptBR(name) {
  if (!name) return name;
  let s = PT_BR_WORDS[name] || name;
  for (const [a, b] of Object.entries(PT_BR_WORDS)) if (s.includes(a)) s = s.replace(a, b);
  return s.replace(/ónia\b/g, 'ônia').replace(/énia\b/g, 'ênia').replace(/ómen/g, 'ômen');
}
