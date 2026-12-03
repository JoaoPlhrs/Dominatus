# Dominatus

Estratégia territorial em tempo real no navegador. Escolha onde começar num
mapa real, construa, dispute fronteiras setor a setor e negocie alianças
contra rivais controlados pelo computador. O mapa inteiro é um mosaico de
pedra.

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

Atalhos: Espaço pausa; 1, 2 e 3 mudam a velocidade; setas movem o mapa; + e −
dão zoom; H volta à capital; 0 mostra o mapa inteiro; D abre a diplomacia;
C abre a crônica; / busca um território; Esc fecha painéis e abre o menu.

## Documentação

- [docs/research-notes.md](docs/research-notes.md): pesquisa sobre os jogos de
  referência e sobre como evitar a cara de "feito por IA", com o que foi lido
  e o que não pôde ser acessado.
- [docs/design-direction.md](docs/design-direction.md): direção visual.
- [docs/architecture.md](docs/architecture.md): stack, motor determinístico,
  comandos, renderização e caminho para multijogador.
- [docs/game-balance.md](docs/game-balance.md): fórmulas, travas contra bola
  de neve e resultados das simulações.
- [docs/map-data.md](docs/map-data.md): fontes, licença e transformações dos
  mapas.

## Limitações conhecidas

- **Sem multijogador.** O motor está separado da interface e aceita só
  comandos validados, como um servidor autoritativo precisaria, mas não há
  rede, salas nem contas.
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
- **Celular**: a interface se adapta a telas estreitas, mas foi testada só em
  emulação (390 × 844) e pensada primeiro para mouse e teclado.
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
