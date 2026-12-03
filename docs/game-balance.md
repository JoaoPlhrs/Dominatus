# Balanceamento

Todos os números são **parâmetros de protótipo**, ajustados com simulações
de partidas só de bots. Eles não substituem partidas com pessoas. Os valores
vivem em `src/game/config/` (ver [architecture.md](architecture.md)); este
documento explica as fórmulas, as travas contra bola de neve e o que as
simulações mostraram.

## Objetivos

- Uma partida dura **pelo menos 10 minutos**; no mapa-múndi, de 15 a 25.
- Nos primeiros segundos já há o que fazer: escolher onde construir e qual
  vizinho neutro disputar.
- Construir compete com expandir: o mesmo tesouro paga obras, disputas e
  mobilização.
- Quem cresce paga mais para manter o que tem; quem é pequeno ainda consegue
  reagir.
- O jogador entende por que uma disputa terminou como terminou.

## Recursos

| Recurso | Para que serve | De onde vem |
| --- | --- | --- |
| Tesouro | Obras, custo de lançar disputas, mobilização paga, envios, rotas | Renda dos territórios e do comércio, menos manutenção e administração |
| Reserva | Capacidade abstrata de disputar e defender | Regenera com territórios, população e estabilidade, até um limite |
| Prontidão | Multiplica a força das disputas lançadas | Cai ao lançar uma disputa grande e volta aos poucos |
| População | Renda, limite e geração de reserva | Cresce em curva logística até a capacidade do território |
| Estabilidade | Multiplica renda e geração de reserva | Tende a um alvo; cai depois de conquistas e durante disputas |
| Infraestrutura | Renda e capacidade populacional | Cresce devagar, mais rápido com centros urbanos e comerciais |

### Renda de um território (tesouro/s)

```
(0,9 + 0,55 × população^0,6) × índice econômico × estabilidade × infraestrutura × construções

  população      milhões de habitantes (Natural Earth), crescendo na partida
  índice econ.   1,25 … 0,85, pelo grupo de renda do país (Natural Earth)
  estabilidade   0,35 + 0,65 × estabilidade/100
  infraestrutura 0,8 + 0,4 × infraestrutura/100
  construções    1 + bônus do centro urbano (até 0,32) + do centro comercial (até 0,8)
```

O expoente 0,6 achata a diferença entre regiões muito e pouco populosas:
um território com 100 milhões rende cerca de 3 vezes um de 10 milhões, não 10.

### Custos que crescem com o tamanho

- **Administração**: `0,08 × (territórios − 3)^1,5` por segundo. Com 10
  territórios custa 1,5/s; com 40, 18/s; com 80, 54/s.
- **Sobre-extensão**: o alvo de estabilidade cai 0,15 ponto por território
  acima de 12, até 18 pontos. Menos estabilidade é menos renda e menos reserva.
- **Repetição**: cada construção do mesmo tipo que a facção já tem encarece a
  próxima em 7%.
- **Manutenção**: cada nível de construção custa de 0,35 a 3 por segundo.

### Reserva

```
limite  = 140 + Σ territórios (10 + 6 × √população) + bases terrestres (110 / 240 / 400)
geração = (0,8 + Σ territórios (0,18 + 0,1 × √população) × (0,4 + 0,6 × estabilidade/100))
          × (1 + bônus das bases terrestres, até +120%), mais lenta perto do limite
```

**Mobilização paga**: comprar reserva com tesouro custa
`3 × (1 + 2 × ocupação²)` por ponto, ou seja, de 3 a 9 conforme a reserva já
está cheia. É o principal destino do tesouro sobrando, e não passa do limite.

## Disputas

1. O jogador escolhe o alvo, **um setor** da fronteira e quanto da reserva
   comprometer. A prévia mostra força, resistência estimada, razão, risco e
   tempo de chegada.
2. Lançar custa `8 + 0,3 × reserva comprometida` de tesouro e derruba a
   prontidão em `0,28 × comprometido/limite` (mínimo 0,55).
3. A reserva viaja até o setor (velocidade por terra, mar ou ar; o terreno
   do setor muda o tempo). O defensor é avisado e pode responder, investir
   em estabilidade, pedir apoio a aliados ou propor trégua.
4. Quando a disputa fica ativa:

```
força       = reserva comprometida × prontidão × (1 + base terrestre de origem + fronteira longa)
resistência = (própria + reserva local + respostas) × terreno × (1 + defesa urbana)
própria     = (6 + 4 × população^0,55) × (0,5 + 0,5 × estabilidade/100)
```

5. Os dois lados perdem força **no mesmo ritmo**. Quem zera primeiro perde.
   O ritmo é calibrado para uma disputa equilibrada durar ~11 s, nunca menos
   de 4 s, mais lenta em terreno difícil. Como os dois perdem igual, o
   resultado é previsível pela razão entre força e resistência, que é
   exatamente o que a prévia mostra; só reforços, respostas e apoio de
   aliados chegando no meio mudam o desfecho.
6. Vitória: o território muda de dono, perde 10% da população (menos com
   defesa urbana) e 15 pontos de infraestrutura, a estabilidade vai a 28 e
   cada construção perde um nível. Parte da força restante (35%) fica como
   reserva local. Se era uma capital, a facção que a perdeu muda a capital
   para seu território mais populoso e perde 8 de estabilidade em todos.
7. Derrota: recarga de 25 s antes de disputar o mesmo alvo de novo.

Riscos: razão ≥ 1,6 é risco baixo; de 1,15 a 1,6, médio; abaixo, alto.

### Terreno dos setores

| Terreno | Resistência | Ritmo | Deslocamento |
| --- | --- | --- | --- |
| Planície | ×1,00 | ×1,00 | ×1,00 |
| Planalto | ×1,10 | ×0,90 | ×1,10 |
| Floresta | ×1,12 | ×0,85 | ×1,15 |
| Tundra | ×1,12 | ×0,75 | ×1,30 |
| Colinas | ×1,18 | ×0,85 | ×1,15 |
| Estreito | ×1,20 | ×0,80 | ×1,20 |
| Alagado | ×1,22 | ×0,70 | ×1,30 |
| Travessia marítima | ×1,35 | ×0,60 | ×1,00 |
| Serra | ×1,40 | ×0,65 | ×1,35 |
| Deserto | ×1,05 | ×0,80 | ×1,25 |

O terreno de cada setor vem das regiões geográficas do Natural Earth que a
fronteira cruza (ver [map-data.md](map-data.md)).

## Construções

| Construção | Nível I (custo / tempo / manutenção) | Efeito principal |
| --- | --- | --- |
| Centro urbano | 170 / 12 s / 0,35 | +25% a +80% de capacidade populacional, crescimento e renda local |
| Centro comercial | 220 / 14 s / 0,45 | +25% a +80% de renda local, 1 a 3 vagas de rota |
| Defesa urbana | 150 / 10 s / 0,35 | +22% a +65% de resistência; protege estabilidade e população |
| Base terrestre | 210 / 15 s / 0,55 | +110 a +400 de reserva máxima, prontidão, ponto de mobilização |
| Base naval | 240 / 16 s / 0,65 | Libera travessias marítimas; comércio e velocidade no mar |
| Base aérea | 400 / 22 s / 1,3 | Ligação rápida dentro do alcance, com recarga entre usos |

Cada território aceita até três tipos, cada um com três níveis. Cancelar uma
obra devolve 80%; desmontar devolve 25% do nível atual.

## Diplomacia e travas contra abuso

- Alianças: até 1 por facção em mapas de até 80 territórios, 2 nos maiores.
  Aliados não se disputam, podem compartilhar visão, enviar tesouro e apoio.
- Encerrar uma aliança abre 40 s sem disputas entre os dois, custa 25 de
  reputação e 90 s de espera para nova aliança.
- Envio de tesouro entre aliados: no máximo 30% do tesouro por vez, 30 s
  entre envios, 1.200 a cada 5 min. Apoio em disputa: no máximo 50% da reserva
  livre por envio.
- Propostas expiram em 30 s; recusa ou silêncio impedem repetir a mesma
  proposta por 90 s. Bots não fazem propostas no primeiro minuto.
- No máximo 3 disputas ativas por facção e 6 deslocamentos em andamento.

## Metas de domínio por mapa

A especificação sugeria testar uma meta entre 65% e 75%, ajustada por mapa e
participantes, sem fixar o valor no código. A meta agora é um **dado de cada
mapa** (`victoryShare` em `scripts/maps/maps.config.mjs` e no JSON), que o
menu usa como padrão e o jogador pode trocar de 35% a 80%.

As simulações mostraram que, com 60% em todos os mapas, **nenhuma partida em
mapa grande terminou por domínio**: o líder fechava com 16% a 54% do mapa no
tempo-limite. Só a Oceania (35 territórios) chegava lá, às vezes antes de 10
minutos. Por isso:

| Mapa | Territórios | Rivais padrão | Tempo-limite | Meta sugerida |
| --- | --- | --- | --- | --- |
| Mundo XL | 1.828 | 11 | 45 min | 30% |
| Mundo | 237 | 9 | 25 min | 50% |
| Pangeia (fictício) | 160 | 7 | 20 min | 50% |
| Mar Interior (fictício) | 150 | 7 | 20 min | 55% |
| Ásia | 130 | 7 | 20 min | 55% |
| África | 130 | 7 | 20 min | 55% |
| Europa | 108 | 7 | 20 min | 55% |
| América do Norte | 78 | 5 | 18 min | 60% |
| América do Sul | 76 | 5 | 18 min | 60% |
| Oriente Médio | 77 | 5 | 18 min | 55% |
| Sudeste Asiático | 70 | 5 | 18 min | 60% |
| Arquipélago | 53 | 4 | 15 min | 60% |
| Oceania | 35 | 4 | 15 min | 70% |

Nos mapas grandes, a vitória por domínio continua difícil e a maioria das
partidas termina por pontos no tempo-limite. Isso é intencional neste
protótipo: o tempo-limite garante a duração, e os pontos premiam território
(peso 1,0), renda (0,35), população (0,2) e estabilidade (0,15).

No Mundo XL a meta é baixa (30%) porque, numa simulação de 45 min com 12
bots, o líder chegou a 337 territórios (18% do mapa) e cerca de 300
territórios ainda estavam neutros aos 17 min. A partida simulada inteira levou
44,7 s de processamento para 45 min de jogo (cerca de 1,7 ms por passo de
0,1 s), folga grande para rodar em tempo real no navegador do anfitrião.

## Modo Ascensão

Cada potência combina **modificadores** (números somados ou multiplicados nas
fórmulas de sempre) com **uma mecânica própria**: um decreto com recarga
(ativo) ou uma regra permanente (passiva). Todos os valores estão em
`src/game/config/powers.ts` (`POWERS` e `POWER_RULES`); os efeitos são
aplicados em `src/game/systems/powers.ts` e nos pontos das fórmulas que eles
tocam (renda, reserva, obras, estabilidade, disputas, deslocamentos, rotas,
alianças).

| Carta | Modificadores | Mecânica |
| --- | --- | --- |
| Coroa Imperial | administração −30%, força contra neutros +15%, estabilidade-alvo −4 | Anexação (75 s): toma um neutro vizinho pagando conforme a resistência |
| Estado-Quartel | limite de reserva +30%, regeneração +25%, renda −12% | Mobilização Geral (150 s): +50% do limite na reserva; −12 de estabilidade em tudo |
| Socialismo de Mercado | obras −20% de custo e 15% mais rápidas, estabilidade-alvo +4 | Zona Econômica Especial (30 s): até 3 zonas com renda ×1,75 |
| República Mercantil | +3 rotas, rotas +30%, limite de reserva −15% | Contratar Mercenários (60 s): até 60 de reserva a 2,2 por ponto |
| Talassocracia | deslocamento por mar +60%, costeiros rendem +10% | Desembarque: disputas por mar com força +30% e preparação −30% |
| Horda das Estepes | deslocamento por terra +50%, preparação −25%, obras +30%, renda −10% | Saque: tesouro na hora a cada conquista |
| Federação | perda por tamanho −60%, administração −15% | Milícias Estaduais: reserva local se refaz até 35% |
| Regime do Fervor | estabilidade-alvo +8, conquistas com +22, renda −5% | Fervor: defesa até +35% com estabilidade 100 |
| Tecnocracia | deslocamento aéreo +50%, obras 25% mais rápidas | Inovação: +1,5% de renda por nível construído, até +30% |
| Autocracia | capital com defesa +50%, estabilidade mínima 35 | Lei Marcial (150 s): 30 s de +20 de estabilidade e defesa +25%, renda pela metade |
| Liga de Cidades | +1 aliança, administração +10% | Liga: +8% de renda e defesa por aliança |
| Estado de Bem-Estar | crescimento +50%, estabilidade-alvo +6, limite de reserva −15% | Rede de Proteção: dívida não derruba a estabilidade, disputas a derrubam pela metade |
| Hegemonia Liberal | renda +10%, mobilização paga −25% | Sanções (120 s): rival com renda −15% e rotas pela metade por 45 s |
| Vanguarda Revolucionária | conquistas com +10 de estabilidade | Agitação: +40% contra territórios instáveis, +15% contra facções maiores |
| Fortaleza Isolada | defesa +25%, −2 rotas, ataque −10% | Fechar Fronteiras (150 s): 40 s de +8 s de preparação e −20% de força para quem ataca você |
| Petroestado | obras +15%, estabilidade-alvo −3 | Fundo Soberano: 1,2% do tesouro a cada 10 s, até 6/s |

Princípios usados para equilibrar: toda carta tem um custo visível (renda,
reserva, obras ou estabilidade) junto do ganho; nenhum decreto conquista
território de outro jogador diretamente; os decretos começam a valer depois
de 20 s de partida e têm recarga de 30 a 150 s. Os bots recebem cartas
sorteadas e usam os decretos com as mesmas regras.

O equilíbrio entre as cartas foi verificado só por testes de cada mecânica e
por partidas de bots com potências; ainda **falta medir com pessoas** quais
cartas vencem mais.

## Simulações

Comando: `npm run sim -- <mapa> <partidas> <dificuldade> [bots]`. Cada
partida simulada roda em 0,2 a 4,2 s reais. Os números abaixo são de 2 a 3
partidas por linha, com o número padrão de bots do mapa mais um (o lugar do
jogador), metas da tabela acima e o tempo-limite padrão.

| Mapa | Dificuldade | Duração | Como terminou | Líder no fim | Disputas | 1ª conquista |
| --- | --- | --- | --- | --- | --- | --- |
| Mundo (10 bots) | normal | 25 min | 3 por pontos | 16% a 22% do mapa | 387 a 764 | 11–12 s |
| Ásia (8) | normal | 20 min | 3 por pontos | 31% a 36% | 336 a 404 | 12 s |
| África (8) | normal | 20 min | 3 por pontos | 37% a 39% | 321 a 402 | 11–13 s |
| Europa (8) | fácil | 20 min | 3 por pontos | 26% a 36% | 642 a 839 | 11–12 s |
| Europa (8) | normal | 20 min | 3 por pontos | 26% a 41% | 358 a 382 | 11–12 s |
| Europa (8) | difícil | 20 min | 3 por pontos | 25% a 47% | 209 a 270 | 11–12 s |
| América do Norte (6) | normal | 18 min | 3 por pontos | 33% a 54% | 216 a 227 | 11–12 s |
| América do Sul (6) | normal | 18 min | 3 por pontos | 34% a 53% | 211 a 261 | 11–13 s |
| Arquipélago (5) | normal | 15 min | 3 por pontos | 36% a 58% | 116 a 140 | 12 s |
| Oceania (5) | fácil | 15 min | 3 por pontos | 63% a 69% | 74 a 154 | 14–15 s |
| Oceania (5) | normal | 11,7 a 15 min | 2 por domínio, 1 por pontos | 66% a 74% | 46 a 62 | 13–14 s |
| Oceania (5) | difícil | 9 a 15 min | 1 por domínio, 2 por pontos | 60% a 71% | 39 a 59 | 13–15 s |

O que os números dizem:

- **Duração**: todas as partidas passaram de 10 minutos, exceto uma na
  Oceania com bots difíceis (9 min). O mapa-múndi vai até os 25 min.
- **Início**: a primeira conquista acontece aos 11–15 s, sempre de terra
  neutra. Em 4 a 6 minutos a maior parte dos neutros já tem dono.
- **Bola de neve**: ninguém dispara. No mapa-múndi o líder tem de 16% a 22%
  do mapa no fim; na Europa, de 25% a 47%.
- **Dificuldade**: na Europa, bots fáceis lançaram de 642 a 839 disputas e
  os difíceis, de 209 a 270; com bots difíceis o líder terminou maior (até
  47% do mapa).
- **Alianças**: de 0 a 6 alianças ativas no fim, conforme o mapa.

## Problemas conhecidos e próximos passos

- **Tesouro acumulado no fim dos mapas Mundo e Ásia.** Facções com
  territórios muito populosos chegam a 300–760 de renda por segundo e
  acumulam de 50 a 190 mil de tesouro: as construções já estão no máximo e a
  reserva no limite, então sobra dinheiro sem destino. Nos outros mapas o
  tesouro fica entre algumas centenas e 3 mil. Possíveis soluções: um quarto
  nível de construção, investimento em infraestrutura pelos bots, ou custo
  administrativo proporcional à renda.
- **Mapa-múndi parado depois dos 10 minutos em algumas sementes.** Em uma das
  três partidas simuladas, quase nenhum território mudou de dono entre os
  minutos 10 e 25: os vizinhos se equilibram e as disputas falham. Bots são
  cautelosos por perfil; um jogador humano tende a quebrar esse equilíbrio,
  mas isso não foi medido.
- **Ilhas remotas ficam neutras**: territórios ligados só por travessia
  marítima exigem base naval, e os bots só a constroem quando faltam alvos
  por terra. No Mundo, de 8 a 15 territórios terminam neutros.
- **Faltam partidas com pessoas.** As simulações medem bots contra bots. O
  que um jogador humano sente (entender os primeiros 30 segundos, se
  construir compensa, se as alianças mudam decisões) só se mede jogando.
