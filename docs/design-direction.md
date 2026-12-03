# Direção visual

Dominatus é um jogo sobre fronteiras, território e pedra. A direção visual
sai daí: **o mapa é um mosaico romano vivo**. Cada território é assentado em
tesselas, as facções são mármores antigos, a moldura do mapa é uma faixa de
tesselas como nos pisos com mapas, e uma conquista vira as pedras uma a uma.

Este documento existe para que decisões futuras não voltem ao padrão
genérico descrito em [research-notes.md](research-notes.md#2-como-evitar-a-cara-de-ia).

## Material

| Papel | Material | Valor |
| --- | --- | --- |
| Mar | esmalte verde-azulado em fileiras (andamento) | `#18454D`, fundo `#0E2B31` |
| Terra neutra | calcário | `#D6CCB6`, contorno `#7A6E59` |
| Placas da interface | pedra escura com veios quentes | `#2B2621`, `#3A332B`, `#4A4137` |
| Rejunte | argamassa escura | `#16110D` |
| Ação e destaque | tessela de ouro | `#D9AE4A`, claro `#F2CF6B` |
| Perigo | rosso antico | `#D0604C` |
| Bom | verde antico | `#8CBF74` |

O fundo da página é `#231D18`, a pedra mais escura. Não existe tema claro:
o jogo tem a própria paleta e a mantém em qualquer esquema do sistema.

### Facções

Doze mármores e pedras usados em mosaicos antigos, cada um com **cor e padrão
próprios** (a posse nunca depende só da cor): rosso antico (liso), verde
antico (listras), giallo antico (pontos), lápis-lazúli (diagonal), pórfiro
(xadrez), ocre (escamas), serpentina (losangos), rosa portasanta (ondas),
africano (cruzes), bigio (tramas), ametista (anel) e esmeralda (degraus).
Os nomes das facções seguem a pedra: Casa Rubra, Liga Verde, Ordem Azul…
Nenhum nome remete a Estados reais. Definição em
`src/game/config/factions.ts`.

## Tipografia

- **Castoro Titling** para o logotipo e títulos de placas: letreiro de
  inscrição lapidar. O nome aparece sempre como Dominatus (a fonte só tem
  maiúsculas, então lê-se DOMINATUS).
- **Alegreya Sans** para todo o resto: humanista, com caráter caligráfico,
  legível em tamanhos pequenos e com algarismos alinhados para números.

Texto em caixa de frase. Rótulos sem caixa-alta espaçada. Números no padrão
brasileiro (vírgula decimal).

## Ícones

Todos os ícones são **glifos de 7×7 tesselas** desenhados para o jogo
(`src/render/glyphs.ts`). O mesmo desenho é usado no canvas do mapa e em SVG
na interface, para que tudo pareça feito do mesmo material. Nenhum emoji,
nenhuma biblioteca de ícones.

## Mapa

- O mar preenche só a área da projeção (oval no mapa-múndi, leque nos mapas
  regionais); fora dela fica a pedra escura, separada por uma faixa de
  tesselas douradas.
- O mar é desenhado em fileiras que acompanham a costa, como o *andamento*
  dos mosaicos.
- Cada território recebe uma camada de tesselas (rejunte, variação de tom),
  e cada facção, o padrão da sua pedra.
- Conquista: as tesselas viram da cor antiga para a nova num anel que se
  espalha a partir do setor disputado.
- Disputas aparecem como um marcador de sete tesselas sobre o setor, com o
  glifo de disputa.
- Capitais têm o glifo de coroa mural; rótulos só quando cabem.

## Interface

- Placas de pedra escura com uma faixa de guilhoché no topo, e uma *tabula
  ansata* (placa com alças) como barra superior.
- O ouro marca só o que é acionável ou o que pede atenção agora.
- Raios de borda pequenos e diferentes por papel; sombras só para separar
  placas do mapa.
- Movimento só quando responde a algo: troca de dono, aviso novo, painel
  abrindo. "Reduzir movimento" desliga as animações do mapa.

## Coisas que este jogo não faz

Gradiente roxo; Inter; vidro fosco; emoji; herói centralizado com três
cartões; caixa-alta espaçada em rótulos; mesmo raio e mesma sombra em tudo;
textos de marketing; ícones de bibliotecas genéricas.
