# Notas de pesquisa

Pesquisa feita em 2 de dezembro de 2026, no início do projeto. Este documento
separa três coisas que não devem se misturar:

- **Lido**: página aberta e lida diretamente.
- **Resumo de busca**: trecho devolvido por um mecanismo de busca. A página
  em si não foi aberta, então o conteúdo não foi conferido na fonte.
- **Não acessado**: tentativa que falhou. Nada foi preenchido de memória.

O ambiente de desenvolvimento tem a rede restrita. Os domínios
`territorial.io`, `wiki.openfront.io` e `terra-front.io`, além de vários blogs
de design, falharam com erro de DNS (`ENOTFOUND`). Por isso quase todo o
conteúdo sobre os jogos de referência abaixo é **resumo de busca**.

## 1. Jogos de referência

### Territorial.io

| Página | Situação |
| --- | --- |
| [Wiki: Gameplay](https://territorial.io/wiki/gameplay), [FAQ](https://territorial.io/wiki/faq), [página inicial](https://territorial.io/) | Não acessado (DNS) |
| [Wiki: Gameplay](https://territorial.io/wiki/gameplay), [changelog](https://territorial.io/changelog), [tutorial](https://territorial.io/tutorial) | Resumo de busca |

O que os resumos de busca disseram:

- Um ataque por terra mira terra neutra ou um único outro jogador e só
  conquista pixels vizinhos ao próprio território, em passos sucessivos ao
  longo da frente.
- Atacar terra neutra custa um valor fixo por pixel. Atacar um jogador drena o
  saldo dele, então quem tem muito saldo por pixel é caro de atacar.
- O saldo paga ataques e defende o território, e gera juros: saldos maiores
  rendem mais.
- Barcos cobram uma taxa proporcional ao saldo. O changelog de 26/11/2026
  (2.17.17) mudou o comportamento dos navios.

### OpenFront

| Página | Situação |
| --- | --- |
| [Repositório no GitHub](https://github.com/openfrontio/OpenFrontIO) (README) | **Lido** |
| [Wiki](https://wiki.openfront.io/) e páginas de construções, ouro, mapas, porto e nações | Não acessado (DNS) |
| [Wiki](https://wiki.openfront.io/), [Maps](https://wiki.openfront.io/Maps/), [Trade Ship](https://wiki.openfront.io/Trade_Ship/), [Railroad](https://wiki.openfront.io/Railroad/) | Resumo de busca |

Lido no README:

- Jogo de estratégia em tempo real no navegador, focado em controle
  territorial e alianças. É um fork/reescrita do WarFront.io.
- Código em TypeScript, com cliente, servidor e um pacote de **simulação
  determinística** separado. Reproduzir uma partida exige o mesmo commit.
- Licenças: código em **AGPL-3.0**; assets sob licença separada (o selo diz
  CC BY-SA 4.0; o arquivo de licença dos assets não foi lido). Versões
  modificadas precisam manter os avisos de autoria.

Resumo de busca sobre a wiki: cidades aumentam a população máxima; postos de
defesa fortalecem fronteiras próximas; portos ficam na costa, geram comércio
com navios entre países e liberam navios de guerra; fábricas criam ferrovias
entre construções próximas.

### TerraFront

| Página | Situação |
| --- | --- |
| [Página inicial](https://terra-front.io/) e [wiki](https://terra-front.io/wiki/) | Não acessado (DNS) |
| [Página inicial](https://terra-front.io/), [estatísticas](https://terra-front.io/stats/), [partidas](https://terra-front.io/matches/) | Resumo de busca |

Resumo de busca: estratégia territorial multijogador em tempo real no
navegador, em mapas 2D de pixels, com tropas, ouro e alianças; partidas
públicas, solo contra bots, cenários históricos e um modo chamado The Tower.
Na data da busca, a página dizia que o servidor público estava fora do ar.
A busca também achou um projeto desktop sem relação aparente com o mesmo nome
([volnalabs/game](https://github.com/volnalabs/game)). Nada sobre terreno,
clima ou fortalezas pôde ser confirmado.

### O que isso mudou no projeto

Os três jogos compartilham convenções de gênero (começar pequeno, expandir em
tempo real, uma economia que alimenta a força, alianças). Convenções de gênero
não pertencem a ninguém; regras, números, nomes, mapas e arte sim. Por isso
Dominatus foi desenhado de propósito em outra direção:

| Nos jogos de referência (segundo as fontes acima) | Em Dominatus |
| --- | --- |
| Mapa de pixels; a frente avança pixel a pixel | Territórios são regiões administrativas reais (Natural Earth), disputadas inteiras |
| Um único saldo paga tudo e rende juros | Dois recursos separados: **tesouro** (economia) e **reserva** (capacidade de disputa). Sem juros sobre saldo |
| Ataque em toda a frente com um vizinho | O jogador escolhe **um setor** da fronteira; o terreno do setor muda a resistência e o ritmo |
| Resultado emerge da simulação | **Prévia** antes de confirmar (força, resistência, risco, tempo) e **explicação** depois |
| Barcos e navios como unidades | Travessias marítimas abstratas, liberadas por base naval; nada de unidades no mapa |
| Ferrovias, mísseis, navios de guerra | Fora do escopo. Seis construções próprias com níveis e manutenção |
| Arte em pixel | Mosaico romano em tesselas (ver [design-direction.md](design-direction.md)) |

Nenhum código, asset, nome, mapa, texto ou fórmula desses jogos foi usado.
O OpenFront serviu apenas como confirmação de que um motor determinístico
separado da interface é um bom caminho para multijogador; a implementação de
Dominatus foi escrita do zero (ver [architecture.md](architecture.md)).

## 2. Como evitar a "cara de IA"

O pedido foi um jogo bonito que não pareça feito por IA. As fontes abaixo são
quase todas blogs, agências e fornecedores de ferramentas, então tratam de
consenso da comunidade, não de estudos controlados.

### Fontes

- **Lido**: [Anti-AI-slop ban list (Laith0003/ux-skill)](https://github.com/Laith0003/ux-skill/wiki/Anti-AI-slop-ban-list).
- **Resumo de busca**:
  [How to Fix AI Slop in Web Design, Tell by Tell](https://capitalandcompute.net/blog/fix-ai-slop-design/),
  [AI Slop Fonts and Gradients](https://www.925studios.co/blog/ai-slop-design-tells),
  [Why Your AI Keeps Building the Same Purple Gradient Website](https://prg.sh/ramblings/Why-Your-AI-Keeps-Building-the-Same-Purple-Gradient-Website),
  [AI purple problem](https://dev.to/jaainil/ai-purple-problem-make-your-ui-unmistakable-3ono),
  [Why every AI-built website looks the same](https://dev.to/alanwest/why-every-ai-built-website-looks-the-same-blame-tailwinds-indigo-500-3h2p),
  [Why AI design looks generic](https://superdesign.dev/blog/why-ai-design-looks-generic),
  [AI design slop: overused UI patterns](https://noqta.tn/blog/ai-design-slop-overused-ui-patterns-fix-2026),
  [How to de-slopify your designs](https://uxdesign.cc/how-to-de-slopify-your-designs-4c40c57c1dc9).
- **Interface de jogos (resumo de busca)**:
  [Beastieball: linguagem visual da interface](https://gamedeveloper.com/art/deep-dive-developing-a-clear-and-consistent-visual-language-in-the-ui-of-beastieball),
  [HUD de The Long Dark](https://gamedeveloper.com/design/long-dark-survival-game-hud-ui),
  [Borrowing without copying](https://gdevelop.io/blog/borrowing-without-copying-ui).

### Sinais citados com mais frequência

- **Tipografia**: Inter em tudo; nenhuma decisão tipográfica visível; títulos
  e botões em Title Case; rótulos em caixa-alta espaçada.
- **Cor**: gradiente roxo/índigo (a paleta padrão do Tailwind aparece como
  causa provável); brilho em tudo; texto em gradiente. A troca do roxo por um
  creme com serifa e acento terracota virou o "próximo padrão".
- **Layout**: herói centralizado seguido de três cartões iguais; espaçamento
  uniforme; nada que guie o olho.
- **Componentes**: glassmorphism reflexivo; o mesmo raio de borda e a mesma
  sombra cinza em todos os elementos; cartões para tudo.
- **Ícones**: emoji no lugar de ícones; estilos de ícone misturados.
- **Movimento**: tudo entra com fade de baixo para cima; animações lentas
  demais em ações rotineiras; estados de foco e desabilitado ausentes.
- **Texto**: números redondos, nomes genéricos, verbos de marketing
  ("potencialize", "desbloqueie").

### O que as fontes recomendam

- Tomar cada decisão visível de propósito, a partir do assunto do produto,
  e escrever essa direção num documento para não voltar ao padrão.
- Uma fonte de exibição com personalidade e uma de texto clara; peso para
  hierarquia.
- Paleta pequena com nomes e papéis definidos; sem gradiente decorativo.
- Poucos efeitos por tela; raios de borda diferentes por papel.
- Um único estilo de ícone; animar só `transform` e `opacity`, de 100 a 300 ms.
- Texto em caixa de frase, com nomes e números reais.
- Para jogos: a interface deve pertencer ao mundo do jogo (The Long Dark usa
  giz e quadro-negro; Beastieball trata a interface como parte do design do
  jogo), com poucas fontes, cores e regras de escala.

### Aplicação em Dominatus

A direção escolhida, com paleta, tipos e regras, está em
[design-direction.md](design-direction.md). Em resumo: o assunto é
território, fronteiras e pedra, então o jogo inteiro é um mosaico romano.
O mapa é desenhado em tesselas; as facções têm nomes de mármores antigos e
cada uma tem um padrão de pedra além da cor; a moldura do mapa é uma faixa de
tesselas; os ícones são glifos de 7×7 tesselas desenhados para o jogo; a
tipografia é Castoro Titling (letreiro lapidar) com Alegreya Sans.

## 3. Dados geográficos

- [Natural Earth](https://www.naturalearthdata.com/) — domínio público.
  Usado para fronteiras, subdivisões, regiões geográficas (terreno) e
  população. Detalhes em [map-data.md](map-data.md).
