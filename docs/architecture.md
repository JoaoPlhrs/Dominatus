# Arquitetura

## Stack

| Peça | Escolha | Por quê |
| --- | --- | --- |
| Linguagem | TypeScript (estrito) | O mesmo código do motor pode rodar no navegador, em testes, na simulação e num servidor Node |
| Interface | React 19 | Painéis, formulários e listas; nada do mapa passa pelo DOM |
| Mapa | Canvas 2D | De 35 a 1.828 territórios (Mundo XL) com polígonos simplificados. `Path2D` em unidades de mapa, camadas em cache e um índice espacial dão de 3 a 10 ms por quadro, sem um elemento DOM por região |
| Build | Vite 8 com `base: './'` | Todos os caminhos ficam relativos: a mesma pasta `dist/` funciona num servidor, numa subpasta ou como Artifact |
| Testes | Vitest | Rodam o motor sem navegador |
| Lint | ESLint 10 + typescript-eslint + regras de hooks do React | |
| Mapas | mapshaper, d3-geo, topojson, polylabel (só no script de geração) | Nada disso vai para o jogo; o jogo lê JSON pronto |
| Rede | Trystero 0.27 (WebRTC, sinalização por relés Nostr públicos) | Sem servidor próprio: o site continua estático. Carregado só quando se abre o online (chunk de ~150 KB, 53 KB comprimido) |

**Por que não WebGL (MapLibre, PixiJS)?** A especificação pedia avaliar.
Com os mapas deste protótipo, o Canvas 2D dá conta e mantém o renderizador
simples: um arquivo, sem shaders, com textura de mosaico feita em
`CanvasPattern`. Para o Mundo XL (1.828 territórios), o que pesava era
desenhar cada borda duas vezes e o índice espacial grosso; agora as bordas
são separadas uma única vez ao carregar o mapa em costa e limites internos
(cada trecho desenhado uma vez), e o índice espacial usa uma grade de 128 × 128
em mapas com mais de 600 territórios. Se um dia for preciso mais, a troca é
localizada: só `src/render/mapview.ts` desenha.

## Pastas

```
src/
  game/                 motor do jogo — sem DOM, sem React, sem relógio real
    config/             regras e dados numéricos (rules, buildings, bots, terrain, factions)
    engine/             estado inicial, laço de simulação, comandos, utilidades
    map/                formato do mapa (types) e grafo de adjacência (graph)
    state/              tipos do estado serializável
    systems/            economia, construção, disputas, deslocamentos, comércio,
                        diplomacia, território, visibilidade, vitória, fórmulas
    bots/               cérebro dos bots
  app/                  host local (relógio, velocidade, pausa), carga de mapas, preferências
  net/                  online: transporte (Trystero ou BroadcastChannel), sessão
                        (salas, código, procura, cartas), anfitrião e cliente, diferenças de estado
  render/               desenho do mapa (mapview), texturas de mosaico, glifos
  ui/                   telas e painéis em React
  audio/                efeitos sonoros sintetizados (Web Audio)
  styles/app.css        estilos da interface
public/maps/            mapas gerados (JSON) e o índice
scripts/maps/           geração dos mapas a partir do Natural Earth
scripts/sim/            simulação de balanceamento sem interface
tests/                  testes do motor e um mapa de teste
```

## Fluxo de uma partida

```
  interface (React)          LocalHost (src/app/host.ts)            motor (src/game)
  ─────────────────          ───────────────────────────            ────────────────
  clique / atalho  ──cmd──▶  dispatch(cmd) ─────────────────────▶  applyCommand(game, p, cmd)
                                                                     valida forma e regras,
                                                                     muda o estado ou recusa
  painéis ◀── versão ~10 Hz  laço com requestAnimationFrame
                             acumula tempo × velocidade ──────────▶  stepGame(game)  (passo de 0,1 s)
  mapa (canvas) ◀── lê o estado a cada quadro
```

- **Comandos.** Toda mudança feita por uma facção, humana ou bot, é um
  `Command` (`src/game/engine/commands.ts`): construir, cancelar, disputar,
  responder, recuar, transferir, abrir rota, propor, aceitar, encerrar
  aliança etc. `applyCommand` valida o formato (vindo da rede, por exemplo) e
  as regras, e devolve `{ ok }` ou `{ ok: false, reason }` em português, que a
  interface mostra.
- **Prévias.** Cada ação com custo tem uma função de prévia pura
  (`previewDispute`, `previewBuild`, `previewRespond`, `previewInvest`…). A
  interface mostra exatamente o que o motor fará; os bots usam as mesmas
  prévias para decidir.
- **Passo fixo.** `stepGame` avança 0,1 s de jogo e chama os sistemas numa
  ordem fixa: economia, construção, deslocamentos, disputas e, uma vez por
  segundo, comércio, diplomacia e vitória; por fim os bots.
- **Host.** `LocalHost` é o único lugar com relógio real. Ele acumula o tempo
  real vezes a velocidade (0,5×, 1×, 2×, 3×), roda quantos passos couberem
  (no máximo 60 por quadro) e avisa a interface cerca de dez vezes por
  segundo (`useSyncExternalStore`). A pausa simplesmente não avança.

## Determinismo e estado

- O estado (`GameState`) é um objeto serializável: números, strings, arrays e
  registros. Nenhuma classe, nenhuma função, nenhuma referência ao mapa.
- O sorteio usa um gerador com semente guardada no próprio estado
  (`rand(state)`); o motor não chama `Math.random`, `Date.now` nem
  `performance.now`.
- O tempo de jogo é arredondado a milissegundos a cada passo para não acumular
  erro de ponto flutuante.
- Há um teste que roda duas partidas só de bots com a mesma semente e compara
  o resultado.

## Online

Não há servidor do jogo: o navegador de quem cria a sala (o **anfitrião**) é
o servidor autoritativo da partida.

**Transporte** (`src/net/transport.ts`). `openRoom(id)` devolve uma `NetRoom`
(enviar para todos ou para um, entrar, sair). Em produção é Trystero: WebRTC
direto entre navegadores, com a troca de convites feita por relés Nostr
públicos. Com `?net=local` vira `BroadcastChannel` (várias abas no mesmo
navegador, sem internet), e `?relay=` troca os relés. Os testes injetam um
hub em memória com `setTransport`.

**Sessão** (`src/net/session.ts`). Uma sala privada é a sala `sala-<código>`.
A procura pública escuta `anuncios-<modo>` por 6 s: anfitriões de salas
públicas anunciam a cada 2,5 s; quem procura entra numa sala anunciada que ainda esteja esperando.
Sem nenhuma, abre uma sala pública e passa a anunciar; se dois jogadores
abrirem salas ao mesmo tempo, o de código maior migra para a do outro. O
anfitrião controla os ajustes e, na Ascensão, distribui as cartas
(`dealCards`) e espera as escolhas por até 25 s.

**Partida** (`src/net/hosts.ts`).

1. `NetHost` estende o host local. Roda `stepGame` num relógio em Web Worker
   (continua andando com a aba em segundo plano), sem pausa nem velocidade.
2. Os clientes só enviam `Command`s. O anfitrião chama `applyCommand` com o
   índice da facção ligada àquela conexão, nunca com um índice enviado pelo
   cliente. O resultado volta ao cliente, que mostra o motivo em caso de
   recusa.
3. A cada 250 ms o anfitrião envia uma diferença do estado
   (`src/net/sync.ts`): escalares que mudaram, listas campo a campo, campos
   rápidos de todos os territórios e uma fatia rotativa dos campos lentos
   (1/8 a cada envio). Memória dos bots e a economia derivada não vão pela
   rede; o cliente recalcula a economia. Medido: 10,8 KB/s por cliente na
   Europa, 16,9 KB/s no Mundo XL; o snapshot inicial tem 22 KB e 234 KB.
4. `NetClient` aplica as diferenças, interpola o tempo entre envios e valida
   cada comando numa cópia local antes de enviar, para responder na hora.
5. Saída: cada lado manda um sinal a cada 2 s e um "tchau" ao fechar a aba.
   Sem sinal por 12 s, a facção do jogador passa para um bot
   (`takeOverByBot`). Quem volta com o mesmo token (guardado no
   `sessionStorage` da aba) recupera a facção. Se o anfitrião some, a
   partida acaba para os outros.

**Limites conhecidos**: o anfitrião pode alterar o próprio navegador e
trapacear; o estado vai inteiro para os clientes, sem filtrar o que cada
facção vê; sem servidor TURN, redes com NAT simétrico podem não conectar; a
procura pública depende dos relés Nostr públicos. Para tirar essas
limitações seria preciso um servidor (Node) rodando o mesmo motor, que já não
depende do navegador.

## Visibilidade e bots

Uma facção vê tudo dos seus territórios, dos territórios de aliados com visão
compartilhada e dos vizinhos desses territórios. Neutros não escondem nada.
Fora disso, a interface mostra estimativas (por exemplo, metade da reserva
local máxima). Os bots usam a mesma regra (`canSee`): não recebem recursos
extras nem informação oculta. A dificuldade muda só ritmo de decisão,
quantidade de alvos avaliados, cautela e chance de reagir
(`src/game/config/bots.ts`). Cada ação de bot é registrada em `state.botLog`
com o motivo, e a crônica da partida mostra esse registro.

## Renderização

`src/render/mapview.ts`:

- Cada território vira um `Path2D` em unidades do mapa, criado uma vez. A
  câmera é só uma transformação (escala e translação), então mover e dar zoom
  não recria geometria.
- Duas camadas em cache: mar (com a moldura de tesselas) e terra (cores,
  padrões e contornos). Elas são 15% maiores que a tela em cada lado e
  guardam a câmera em que foram desenhadas. Arrastar o mapa só desloca a
  imagem; durante o zoom ela é esticada e, quando a câmera para, é refeita
  nítida. Só é refeita no meio de um gesto quando a borda ficaria à mostra ou
  o zoom passa de 2× para qualquer lado.
- Troca de dono não refaz a camada inteira: só o retângulo dos territórios
  que mudaram é redesenhado (com recorte), por cima do mar em cache.
- A cada quadro: copia a camada e desenha por cima animações de troca de
  dono, rotas, destaques, disputas, transferências e rótulos.
- Ritmo de redesenho: imediato quando a câmera, a interface ou a posse muda;
  ~30 quadros por segundo para animações de ambiente (rotas, pulso da
  seleção, marcadores em trânsito, deriva do menu); ~10 por segundo quando só
  os números do jogo mudam; nada quando nada muda.
- A densidade de pixels do canvas é limitada a 2 e a um orçamento de cerca de
  3,7 milhões de pixels (≈ 2560 × 1440). Em telas grandes com densidade 2 o
  canvas teria mais de 8 milhões de pixels para pintar a cada quadro.
- Clique e foco: uma grade uniforme de 48×48 células guarda quais caixas
  delimitadoras tocam cada célula; o teste final usa `isPointInPath`.
- Medido em Chromium sem GPU (renderização por software), 1440 × 900,
  mapa-múndi, uso de CPU da aba e quadros por segundo:

  | Situação | Antes | Depois |
  | --- | --- | --- |
  | Menu (partida de demonstração com deriva) | 100%, 3 q/s | 9%, 60 q/s |
  | Partida a 3×, mapa parado | 31%, 59 q/s | 23%, 60 q/s |
  | Partida a 3×, arrastando o mapa | 100%, 3 q/s | 19%, 60 q/s |
  | Partida pausada | — | 13%, 60 q/s |

  O zoom contínuo pela roda ainda custa (cerca de 60%, 49 q/s), porque a
  camada é refeita a cada 2× de zoom. A partida de demonstração do menu roda
  a 1× (antes 2×).

## Configuração em arquivos de dados

| Arquivo | O que define |
| --- | --- |
| `src/game/config/rules.ts` | Todos os números de economia, população, estabilidade, reserva, disputas, deslocamento, comércio, diplomacia e vitória |
| `src/game/config/buildings.ts` | Construções: custos, tempos, manutenção e efeitos por nível; limites |
| `src/game/config/bots.ts` | Perfis e dificuldades dos bots |
| `src/game/config/terrain.ts` | Modificadores de terreno dos setores |
| `src/game/config/factions.ts` | Cores, padrões e nomes das facções |
| `scripts/maps/maps.config.mjs` | Parâmetros de geração de cada mapa e a meta de domínio sugerida |
| `public/maps/*.json` | Os mapas gerados |

## Testes

`tests/engine.test.ts` usa um mapa de teste pequeno (`tests/fixtures.ts`) e
cobre economia, adjacência e setores, construção (prévia, custo, tempo,
cancelamento, limite de tipos), disputas (preparação, progressão, troca de
dono, derrota com recarga, resposta do defensor, terreno, eliminação, captura
de capital), alianças (proposta, bloqueio de disputa entre aliados, saída com
reputação, transferência com limite, expiração), vitória (domínio mantido,
pontos no tempo-limite, eliminação) e partidas com bots (expansão,
construção e determinismo).

`tests/data.test.ts` confere os treze mapas gerados (coerência com o índice,
meta de domínio, ligações simétricas, terreno válido e grafo conexo: de
qualquer território se chega a todos), a validação de comandos malformados
(índices fora do mapa, construções inexistentes, quantidades negativas ou
`NaN`, facção inexistente, partida encerrada; nenhum deles muda o estado),
rotas comerciais, transferências de reserva e tratados de não agressão.

`tests/powers.test.ts` cobre o modo Ascensão: as 16 cartas, a distribuição,
os modificadores, cada decreto (prévia, custo, recarga, efeito), as regras
permanentes, partidas com vários humanos (escolha simultânea da capital,
início forçado pelo tempo, bot assumindo quem sai) e uma partida só de bots
com potências.

`tests/net.test.ts` roda o online inteiro num hub em memória: o cliente
reconstrói o estado a partir das diferenças (e o envio fica abaixo de
30 KB/s), sala privada do código à partida (cartas, capital, comandos pela
rede, saída virando bot, volta com o mesmo token, recusa de estranhos com a
partida em andamento), códigos inválidos e a procura de partida pública.
