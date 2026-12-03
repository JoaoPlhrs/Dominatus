# Dados de mapa

## Fontes

Todos os mapas reais vêm do [Natural Earth](https://www.naturalearthdata.com/),
que está em **domínio público**. Os arquivos foram baixados do repositório
[nvkelso/natural-earth-vector](https://github.com/nvkelso/natural-earth-vector)
(branch `master`, em 2 de dezembro de 2026):

| Arquivo | Uso |
| --- | --- |
| `ne_10m_admin_1_states_provinces` | Subdivisões (estados, províncias, regiões): a base dos territórios |
| `ne_50m_admin_0_countries` | País de cada subdivisão, população estimada, grupo de renda, continente |
| `ne_50m_geography_regions_polys` | Regiões geográficas (serras, desertos, planícies…): o terreno dos setores |
| `ne_10m_populated_places_simple` | Cidades: distribuem a população do país entre os territórios |

O mapa **Arquipélago** é fictício: as ilhas são geradas por procedimento a
partir de uma semente fixa (`"tesselas"`) e passam pelo mesmo pipeline dos
mapas reais.

Nenhum dado de mapa de outros jogos foi usado.

## Como gerar

```bash
npm run maps
```

```bash
npm run maps -- --only=europe
```

Na primeira execução o script baixa os quatro arquivos para
`scripts/maps/.cache/` (ignorado pelo git, cerca de 50 MB). Os mapas prontos
ficam em `public/maps/` e já estão no repositório, então gerar de novo só é
necessário para mudar algum parâmetro.

## Transformações

Feitas em `scripts/maps/build-maps.mjs`, com parâmetros por mapa em
`scripts/maps/maps.config.mjs`:

1. **Seleção.** Cada mapa define uma caixa (lon/lat) e quais subdivisões são
   jogáveis. Subdivisões vizinhas fora do recorte aparecem como contexto
   (terra cinza, sem dono possível).
2. **Agrupamento.** Subdivisões viram unidades de jogo. No mapa-múndi, países
   grandes são divididos em regiões definidas à mão em
   `scripts/maps/groups.mjs` (por exemplo, Estados Unidos em 11 regiões,
   Brasil em 5); países menores viram um território só. Nos regionais, cada
   país tem um número máximo de territórios e as subdivisões pequenas são
   fundidas com vizinhas até atingir uma área mínima.
3. **Simplificação.** `mapshaper` simplifica preservando a topologia, para
   que vizinhos continuem encostados.
4. **Limpeza.** Ilhas muito pequenas saem; partes pequenas e distantes são
   absorvidas; partes grandes e distantes (como ilhas afastadas) viram
   territórios próprios.
5. **Fronteiras e setores.** A topologia compartilhada dá cada fronteira
   terrestre entre dois territórios. Cada fronteira é cortada em setores de
   comprimento parecido (de 200 a 700 km, conforme o mapa). O terreno de cada
   setor é a região geográfica do Natural Earth sob o ponto médio (a de maior
   prioridade, se houver várias). Sem região, o terreno sai da latitude, com
   sorteio determinístico.
6. **Travessias.** Territórios costeiros próximos ganham ligações marítimas:
   *estreito* (curto, não exige base naval) ou *travessia* (exige base naval
   no território de partida), limitadas por distância e quantidade.
7. **População e economia.** A população estimada do país é dividida entre
   seus territórios pelas frações definidas nos grupos (mapa-múndi) ou pelo
   peso das cidades mais a área (regionais). O grupo de renda do país vira um
   índice econômico de 0,85 a 1,25. São valores **abstratos de jogo**.
8. **Projeção.** Equal Earth para o mapa-múndi (sem a Antártida e sem o sul
   de 60° S) e cônica equivalente de Albers para os regionais. O contorno da
   área projetada é gravado no mapa e usado pelo renderizador para desenhar
   o mar e a moldura de tesselas.
9. **Nomes.** Nomes em português do Natural Earth, com limpeza de preposições
   soltas e algumas traduções e correções em `groups.mjs`.

## Formato

Cada `public/maps/<id>.json` tem: nome, descrição, fonte, largura e altura em
unidades do mapa (~8 a 10 mil de largura), meta de domínio sugerida,
contorno da projeção, territórios (anéis do polígono, caixa, ponto de
rótulo, área, população em milhões, grupo de renda, se é costeiro, se é
jogável), fronteiras com setores (pontos, comprimento em km, terreno),
ligações marítimas e o rótulo de cada país. `public/maps/index.json` lista
os mapas para o menu.

| Mapa | Territórios jogáveis |
| --- | --- |
| Mundo | 237 |
| Ásia | 130 |
| África | 130 |
| Europa | 108 |
| América do Norte | 78 |
| América do Sul | 76 |
| Arquipélago | 53 |
| Oceania | 35 |

Todo território jogável tem ao menos uma ligação. Alguns só são alcançáveis
por mar (27 no mapa-múndi, 25 na Oceania).

## Escolhas e aviso

Divisões, agrupamentos e nomes existem para a jogabilidade e **não expressam
posição política**. Algumas regras práticas adotadas:

- Unidades minúsculas que o Natural Earth registra como países à parte, mas
  que não caberiam como território (bases e enclaves como Gibraltar, as bases
  britânicas em Chipre, Guantánamo e Baikonur), são incorporadas ao território
  em volta.
- Entidades sem reconhecimento amplo (Chipre do Norte, Somalilândia) seguem o
  Estado-membro da ONU; Crimeia e Sebastopol seguem a fronteira reconhecida
  pela ONU.
- O restante segue a divisão padrão do Natural Earth (por exemplo, Kosovo,
  Saara Ocidental, Taiwan e Palestina aparecem como no Natural Earth).

O jogo mostra um aviso curto com a fonte e esta ressalva no menu.
