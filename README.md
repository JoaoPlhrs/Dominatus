# Dominatus

Estratégia territorial em tempo real no navegador. Escolha onde começar num
mapa real, construa, dispute fronteiras setor a setor e negocie alianças
contra rivais controlados pelo computador, sozinho ou online com outras
pessoas. O mapa inteiro é um mosaico de pedra.

- **Clássico**: sozinho contra bots ou online.
- **Ascensão** (só online): cada jogador escolhe uma entre três cartas de
  potência, sorteadas de 16, e cada carta muda a economia, a guerra e traz uma
  mecânica própria.
- **PaintWar** (sozinho ou online): cada facção é uma tinta. Você escolhe onde
  nascer e cresce clicando no mapa, célula a célula, por cima das fronteiras,
  tomando a terra dos rivais aos pouquinhos.
- **13 mapas**, abertos pela setinha do seletor: Mundo, Europa, Américas do
  Sul e do Norte, Ásia, África, Oceania, Oriente Médio, Sudeste Asiático, três
  mapas fictícios (Arquipélago, Mar Interior e Pangeia) e o **Mundo XL**, com
  1.828 territórios: os estados, províncias e regiões de cada país.

![Menu com o mapa da Europa ao fundo](docs/img/menu.jpg)

![Início de uma partida na Europa](docs/img/partida.jpg)

## Jogar sem instalar

- GitHub Pages: <https://joaoplhrs.github.io/Dominatus/> (depois de ativar o
  Pages, veja [Publicar](#publicar)).
- Artifact do claude.ai: <https://claude.ai/artifact/1HDewyLApoQfqFyHtvzX1g>.
  O link abre para quem tem acesso a ele; quem é dono da página pode
  compartilhá-la pelo menu de compartilhamento do claude.ai.

## Requisitos

- Node.js 20 ou mais novo (testado com Node 22.23.5 e npm 10.9.9).
- Um navegador atual. Testado em Chromium; Firefox e Safari não foram testados.

### PC fraco

Nos ajustes da partida (Esc), **Gráficos** tem três opções:

- **Automático** (padrão): começa no completo, ou no leve em aparelhos com
  poucos núcleos e pouca memória, e troca sozinho para o leve se os quadros
  começarem a demorar ou a página travar várias vezes.
- **Leve**: canvas sem alta densidade de pixels, animações de ambiente a ~15
  quadros por segundo, painéis atualizados 4 vezes por segundo, tinta do
  PaintWar refeita com menos frequência e sem sombras desfocadas.
- **Completo**: sempre a qualidade máxima.

O mapa também para de pedir quadros quando nada se mexe, e as telas de
partida, o PaintWar e o código online só são baixados quando usados.

## Rodar

```bash
npm install
```

```bash
npm run dev
```

Abra <http://localhost:5173>.

## Testar e verificar

```bash
npm test
```

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm run build
```

`npm run build` gera a pasta `dist/`, que funciona em qualquer servidor de
arquivos estáticos, inclusive numa subpasta. Para ver o build:

```bash
npm run preview
```

## Publicar

O jogo é um site estático: `npm run build` gera `dist/` e é só isso que vai
para o ar. Todos os caminhos são relativos, então funciona na raiz de um
domínio ou numa subpasta.

### GitHub Pages

O fluxo `.github/workflows/pages.yml` roda os testes, gera o build e publica
a cada push no ramo principal. Falta só um ajuste, feito uma vez no GitHub:

1. Abra o repositório → **Settings** → **Pages**.
2. Em **Build and deployment** → **Source**, escolha **GitHub Actions**.
3. Em **Actions**, abra o fluxo "Publicar no GitHub Pages" e use **Run
   workflow** (ou faça um push).

O endereço fica `https://<usuário>.github.io/Dominatus/`.

Para o site aparecer no Google, siga também os passos de
[docs/seo.md](docs/seo.md#o-que-você-precisa-fazer-uma-vez).

### Vercel

O `vercel.json` já diz tudo o que a Vercel precisa (Vite, `npm run build`,
pasta `dist`, cache longo para os arquivos com hash em `assets/`).

1. Em <https://vercel.com/new>, importe o repositório do GitHub.
2. Confira que o preset é **Vite** e clique em **Deploy**. Não há variáveis de
   ambiente.

Cada push gera uma nova versão; pushes em outros ramos geram prévias. Também
dá para publicar pela linha de comando:

```bash
npx vercel --prod
```

## Outras ferramentas

Simular partidas só de bots, sem interface (mapa, partidas, dificuldade e,
opcionalmente, número de bots):

```bash
npm run sim -- europe 3 normal
```

Gerar os mapas de novo a partir do Natural Earth (baixa cerca de 50 MB na
primeira vez; os mapas prontos já estão em `public/maps/`):

```bash
npm run maps
```

Gerar a versão publicável como Artifact do claude.ai (página em
`artifact/dominatus.html` e a lista de arquivos em `artifact/files.json`):

```bash
npm run build:artifact
```

## Como jogar

1. No menu, escolha o mapa, sua cor, o número de rivais, a dificuldade, a meta
   de domínio e o tempo-limite.
2. Clique num território para começar. Ele vira sua capital.
3. **Tesouro** paga obras e disputas; **reserva** é a capacidade de disputar e
   defender. Os dois aparecem na barra superior, com a renda.
4. Clique num território seu para construir (centro urbano, centro comercial,
   defesa urbana, base terrestre, base naval, base aérea) ou enviar reserva e
   fundos.
5. Clique num vizinho e use **Planejar disputa**: escolha o setor da
   fronteira, quanto da reserva comprometer e veja o risco antes de confirmar.
6. Abra a **Diplomacia** para propor alianças, não agressão e trégua, pedir
   apoio e compartilhar visão.
7. Vence quem mantiver a meta de domínio por 20 segundos, eliminar os rivais
   ou tiver mais pontos quando o tempo acabar.

Atalhos (partida sozinho): Espaço pausa; 1, 2 e 3 mudam a velocidade; setas movem o mapa; + e −
dão zoom; H volta à capital; 0 mostra o mapa inteiro; D abre a diplomacia;
C abre a crônica; I esconde ou mostra os painéis (também pelo botão do olho);
/ busca um território; Esc fecha painéis e abre o menu.

## Jogar online

No menu, abra a aba **Online** e escolha o modo (Clássico, Ascensão ou PaintWar):

- **Partida pública**: entra na primeira sala aberta do mesmo modo com
  qualquer pessoa que esteja procurando. Se não houver nenhuma, o jogo abre
  uma sala pública e espera; quando chega o segundo jogador, a partida começa
  sozinha em 45 s.
- **Criar sala privada**: gera um código de 6 dígitos. Quem cria é o
  anfitrião: escolhe mapa, modo, bots, dificuldade e tempo, e começa quando
  quiser.
- **Entrar com código**: digite os 6 dígitos que o anfitrião passou.

Até 8 pessoas por sala; os bots completam as vagas. Todos escolhem a capital
ao mesmo tempo (30 s, depois o jogo escolhe por quem não escolheu). Não há
pausa nem velocidade: o tempo corre igual para todos. Se alguém sai ou cai, a
facção passa para um bot. Quem recarregar a página e entrar de novo com o
mesmo código, na mesma aba, volta para a própria facção (o código fica na
barra superior durante a partida).

### Modo Ascensão

![Escolha entre três cartas de potência](docs/img/ascensao-cartas.jpg)

Depois de o anfitrião clicar em **Distribuir as cartas**, cada jogador recebe
três cartas sorteadas (outro jogador pode receber a mesma) e tem 25 s para
escolher uma; sem escolha, fica a primeira. A
potência fica no alto da coluna da direita durante a partida. Os bots também
recebem uma potência e usam os decretos.

| Carta | Inspiração | Mecânica |
| --- | --- | --- |
| Coroa Imperial | impérios coloniais europeus | **Anexação** (decreto): toma um território neutro vizinho sem disputa, pagando em tesouro |
| Estado-Quartel | militarismo prussiano | **Mobilização Geral** (decreto): soma metade do limite à reserva livre; todos os territórios perdem estabilidade |
| Socialismo de Mercado | modelo chinês | **Zona Econômica Especial** (decreto): até 3 territórios com renda ×1,75 e infraestrutura mais rápida |
| República Mercantil | Veneza e a Liga Hanseática | **Contratar Mercenários** (decreto): compra reserva com tesouro a preço fixo |
| Talassocracia | potências navais | **Desembarque**: disputas por travessia marítima mais fortes e com preparação mais curta |
| Horda das Estepes | impérios nômades | **Saque**: cada conquista rende tesouro na hora |
| Federação | Estados Unidos, Alemanha | **Milícias Estaduais**: cada território refaz sozinho a própria reserva |
| Regime do Fervor | mobilização ideológica do século XX | **Fervor**: a defesa cresce com a estabilidade |
| Tecnocracia | Singapura | **Inovação**: cada nível de obra concluído soma renda e regeneração de reserva |
| Autocracia | partido único | **Lei Marcial** (decreto): 30 s de estabilidade e defesa maiores, com renda pela metade |
| Liga de Cidades | cidades-Estado gregas | **Liga**: cada aliança ativa dá renda e defesa |
| Estado de Bem-Estar | modelo nórdico | **Rede de Proteção**: tesouro negativo não derruba a estabilidade; disputas a derrubam pela metade |
| Hegemonia Liberal | influência dos EUA no pós-guerra | **Sanções** (decreto): 45 s de renda e comércio menores para uma facção rival |
| Vanguarda Revolucionária | movimentos revolucionários | **Agitação**: mais força contra territórios instáveis e facções maiores |
| Fortaleza Isolada | Japão Tokugawa | **Fechar Fronteiras** (decreto): 40 s em que disputas contra você demoram mais e são mais fracas |
| Petroestado | economias do Golfo | **Fundo Soberano**: o tesouro rende juros |

![Partida online com a potência e o decreto no alto da coluna da direita](docs/img/ascensao-partida.jpg)

Os números exatos de cada carta estão em `src/game/config/powers.ts` e em
[docs/game-balance.md](docs/game-balance.md#modo-ascensão).

### Modo PaintWar

![Partida de PaintWar na Europa: cada facção é uma mancha de tinta](docs/img/paintwar.jpg)

No PaintWar as linhas dos países são só desenho: o mapa vira uma grade fina
(cerca de 240 mil células de terra; 300 mil nos mapas-múndi) e cada facção é uma
mancha de tinta que avança célula a célula.

1. **Nascer**: clique onde quer começar e ganhe uma mancha pequena. Os bots e
   as tribos já estão no mapa; sozinho, a partida começa quando você escolhe.
   Online, todos escolhem ao mesmo tempo (30 s).
2. **Expandir**: cada clique envia uma parte das suas tropas (10% a 100%,
   teclas 1 a 6). Em terra livre, a frente se espalha pela sua borda e puxa
   para onde você clicou; cada célula custa tropas, mais em montanha e deserto.
3. **Atacar**: contra outra facção, cada célula custa mais quanto mais tropas
   ela tem em casa por célula. Só avança quem leva mais tropas, e a tomada é
   aos pouquinhos. Frentes opostas se anulam; uma frente pode recuar e devolver
   75% do que sobrou.
4. **Tropas e ouro**: as tropas se recuperam até um teto que cresce com a
   terra. O ouro paga **cidade** (teto maior), **fábrica** (renda), **forte**
   (defesa ×2,2 em volta), **porto** (comércio e mais um barco) e o
   **solvente**, que dissolve a tinta alheia num círculo.
5. **Mar**: clicar numa costa distante manda um barco pela água, partindo da
   sua costa mais próxima; ao chegar, ele vira uma frente.
6. **Proteção e tribos**: nos primeiros 90 s ninguém ataca outra facção. As
   tribos, em cinza, só crescem e se defendem.

Vence quem pintar a meta de terra (de 50% a 90%; padrão 70%), ficar sozinho
ou tiver mais terra quando o tempo acabar. Atalhos: Q cidade, F fábrica,
E forte, R porto, X solvente, H volta para a sua tinta, 0 mostra o mapa
inteiro, espaço pausa (sozinho). As regras ficam em `src/game/paint/`.

### Como funciona a conexão

Não há servidor do jogo. Os navegadores se conectam direto (WebRTC) e se
encontram por relés públicos do protocolo Nostr, usados só para trocar o
convite da conexão (biblioteca [Trystero](https://github.com/dmotz/trystero)).
O navegador do anfitrião roda a partida e envia o estado aos outros cerca de
4 vezes por segundo (de 10 a 17 KB/s por jogador nos mapas testados).

Para testar várias abas no mesmo computador sem internet, abra o jogo com
`?net=local` (as abas conversam por `BroadcastChannel`). `?relay=wss://…`
troca a lista de relés.

## Documentação

- [docs/research-notes.md](docs/research-notes.md): pesquisa sobre os jogos de
  referência e sobre como evitar a cara de "feito por IA", com o que foi lido
  e o que não pôde ser acessado.
- [docs/design-direction.md](docs/design-direction.md): direção visual.
- [docs/architecture.md](docs/architecture.md): stack, motor determinístico,
  comandos, renderização e rede.
- [docs/game-balance.md](docs/game-balance.md): fórmulas, travas contra bola
  de neve e resultados das simulações.
- [docs/map-data.md](docs/map-data.md): fontes, licença e transformações dos
  mapas.
- [docs/seo.md](docs/seo.md): o que faz o site aparecer no Google e em
  assistentes de IA, e os passos que dependem da sua conta (Search Console,
  Bing, descrição do repositório).

## Limitações conhecidas

- **Online sem servidor próprio.** A partida roda no navegador do
  anfitrião; se ele fechar a aba, a partida acaba para todos. O anfitrião
  poderia trapacear alterando o próprio navegador: jogue partidas sérias com
  quem você conhece. Os outros jogadores recebem o estado inteiro do mapa
  (não há neblina filtrada na rede).
- **Conexão.** Sem servidor TURN, redes muito restritas (algumas redes
  corporativas, de escola ou de celular) podem impedir a conexão direta entre
  dois navegadores. A procura por partida pública depende dos relés Nostr
  públicos estarem no ar. O online foi testado com várias abas e dois
  navegadores pelo `BroadcastChannel` e por um relé Nostr local; os relés
  públicos não puderam ser testados do ambiente de desenvolvimento.
- **Mundo XL** pede um computador mais folgado: são 1.828 territórios, o
  arquivo tem 2,9 MB (cerca de 0,8 MB comprimido) e as partidas duram 45 min.
- **Balanceamento só por simulação.** Os números foram ajustados com partidas
  de bots contra bots; faltam partidas com pessoas. Nos mapas Mundo e Ásia,
  facções grandes acumulam tesouro sem destino no fim da partida, e o
  mapa-múndi às vezes fica parado depois dos 10 minutos (detalhes em
  [docs/game-balance.md](docs/game-balance.md)).
- **Bots simples.** Decidem por regras e pesos de perfil, sem planos de longo
  prazo nem ataques combinados entre aliados. Não trapaceiam: veem o mesmo
  que um jogador veria e não recebem recursos extras.
- **Sem salvar partida.** O navegador guarda só as opções do menu e as
  preferências.
- **Celular**: no celular, o minimapa e a crônica viram botões no canto do
  mapa e o painel do território vira uma gaveta que se baixa pela alça. Foi
  testado só em emulação (390 × 844), não num aparelho de verdade.
- **Acessibilidade**: a posse nunca depende só da cor (cada facção tem um
  padrão), há dicas em todos os números e opção de reduzir movimento. O mapa é
  um canvas: leitores de tela usam os painéis e a busca, não o mapa.
- **Mapas**: as divisões são simplificações para o jogo e não expressam
  posição política.

## Créditos e licenças

- Dados de mapa: [Natural Earth](https://www.naturalearthdata.com/), domínio
  público.
- Fontes: Castoro Titling e Alegreya Sans, licença SIL Open Font License,
  carregadas do Google Fonts.
- Ícones, texturas, sons e textos foram feitos para este projeto. Nenhum
  código, arte, nome, mapa ou fórmula de outros jogos foi usado.
- O repositório ainda não define uma licença para o código.
