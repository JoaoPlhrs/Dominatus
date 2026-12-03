# Buscadores e divulgação

Como o site se apresenta ao Google, ao Bing e a assistentes de IA, e o que
falta fazer fora do código para ele aparecer nas buscas.

## O que já está no site

| Peça | Onde | Para quê |
| --- | --- | --- |
| Título e descrição | `index.html` | O texto azul e o resumo do resultado na busca. Dizem com todas as letras que é um **jogo de estratégia, grátis, no navegador**. |
| `canonical` | `index.html`, `sobre/index.html` | Diz ao buscador qual é o endereço oficial de cada página. |
| Open Graph e Twitter | `index.html`, `sobre/index.html` | Título, resumo e imagem quando o link é colado no WhatsApp, Discord, X, Facebook etc. |
| Imagem de compartilhamento | `public/og-image.jpg` (1200 × 630) | O cartão do link. |
| Dados estruturados (JSON-LD) | `index.html` | Descrevem o site como `VideoGame` + `WebApplication` (grátis, navegador, 1 a 8 jogadores, gênero, idioma). É assim que o Google e as IAs entendem que o site é um jogo. |
| Página "Como jogar" | `sobre/index.html` | Página de texto, sem JavaScript, com regras, modos, as 16 potências, mapas e perguntas frequentes. Um jogo em canvas tem pouco texto; esta página dá ao buscador o que ler. O menu do jogo tem links para ela. |
| `<noscript>` | `index.html` | Descrição para quem abre sem JavaScript. |
| `sitemap.xml` | gerado no build | Lista as páginas e a data da última mudança. |
| `robots.txt` | gerado no build | Libera tudo e aponta o sitemap. |
| `llms.txt` | gerado no build | Resumo em Markdown para assistentes de IA (proposta em [llmstxt.org](https://llmstxt.org/)). Nenhum buscador grande promete ler; é barato e não atrapalha. |
| Manifesto e ícones | `public/manifest.webmanifest`, `public/icons/`, `public/favicon.*` | Ícone na aba e nos resultados, e "Adicionar à tela inicial" no celular. |
| IndexNow | `public/<chave>.txt` e o fluxo do Pages | A cada publicação, avisa Bing, Yandex e outros buscadores do protocolo IndexNow que as páginas mudaram. |
| Verificação de dono | variáveis do fluxo | O build acrescenta as etiquetas do Google Search Console e do Bing quando os códigos existem (veja abaixo). |

O endereço usado em tudo isso vem de `SITE_URL` (padrão:
`https://joaoplhrs.github.io/Dominatus/`). Na Vercel, o build usa sozinho o
domínio de produção do projeto.

## O que você precisa fazer (uma vez)

Nada disso dá para fazer pelo código: exige entrar com a sua conta.

1. **Pages publicado pelo fluxo.** Em Settings → Pages → Build and deployment
   → Source, escolha **GitHub Actions**. Hoje o repositório também publica os
   arquivos crus do ramo, que não rodam o jogo; o fluxo espera essa
   publicação terminar e publica a versão certa por cima, mas a troca da
   fonte acaba com a publicação dupla.
2. **Descrição do repositório.** Na página do repositório, na engrenagem de
   "About", preencha a descrição, o site
   (`https://joaoplhrs.github.io/Dominatus/`) e tópicos como `jogo`,
   `browser-game`, `strategy-game`, `multiplayer`. O GitHub é bem rastreado e
   esse link ajuda o Google a achar o site.
3. **Google Search Console** (<https://search.google.com/search-console>):
   1. Adicione uma propriedade do tipo **Prefixo do URL** com
      `https://joaoplhrs.github.io/Dominatus/`.
   2. Em verificação, escolha **Tag HTML** e copie só o valor de `content`.
   3. No GitHub: Settings → Secrets and variables → Actions → aba
      **Variables** → New repository variable, nome
      `GOOGLE_SITE_VERIFICATION`, valor copiado. Rode o fluxo "Publicar no
      GitHub Pages" de novo (Actions → Run workflow) e clique em Verificar.
   4. Em **Sitemaps**, envie `sitemap.xml`.
   5. Em **Inspeção de URL**, cole o endereço do jogo e use **Solicitar
      indexação**; repita com `…/sobre/`.
4. **Bing Webmaster Tools** (<https://www.bing.com/webmasters>): dá para
   importar o site direto do Search Console. O índice do Bing também
   alimenta o DuckDuckGo, o Copilot e a busca de vários assistentes. Se
   preferir a etiqueta, o nome da variável é `BING_SITE_VERIFICATION`.

## Limites do endereço atual

- No GitHub Pages de um repositório (`usuário.github.io/Dominatus/`), os
  buscadores só leem o `robots.txt` da raiz do domínio
  (`usuário.github.io/robots.txt`), que não é deste repositório. O
  `robots.txt` gerado aqui fica em `/Dominatus/robots.txt` e é ignorado. Não
  faz falta para ser indexado (sem `robots.txt` tudo é permitido), mas o
  sitemap precisa ser enviado à mão no Search Console, como no passo 3.
- Um endereço próprio funciona melhor: um domínio (por exemplo
  `dominatus.com.br`) ou o projeto na Vercel (`dominatus.vercel.app`). Na
  raiz, `robots.txt` e sitemap valem automaticamente. Ao mudar, defina a
  variável `SITE_URL` com o novo endereço para que GitHub Pages e Vercel
  apontem o mesmo `canonical`.

## Dois endereços: escolha um principal

O repositório aponta como site `https://dominatus.vercel.app`, e o fluxo
também publica no GitHub Pages. Cada build marca a si mesmo como endereço
oficial (`canonical`), então o Google vê duas cópias do mesmo jogo e escolhe
uma sozinho. Para evitar isso, escolha um endereço principal (a Vercel é o
melhor: fica na raiz do domínio, então `robots.txt` e sitemap valem) e crie a
variável `SITE_URL` com ele (Settings → Secrets and variables → Actions →
Variables, valor `https://dominatus.vercel.app/`). Depois disso o build do
Pages aponta o `canonical` para a Vercel, e só ela precisa ir para o Search
Console. Se usar a Vercel, a propriedade do Search Console é
`https://dominatus.vercel.app/` e o sitemap é
`https://dominatus.vercel.app/sitemap.xml`.

## Quanto tempo e o que mais ajuda

- O Google costuma levar de alguns dias a algumas semanas para indexar um
  site novo, mesmo com o sitemap enviado. O Gemini responde com base na busca
  do Google; quando a página estiver indexada, ele passa a saber que o
  Dominatus é um jogo.
- Aparecer no topo depende de **outros sites apontarem para o jogo** e de
  gente jogando. Os caminhos mais diretos para um jogo de navegador:
  - publicar uma página no [itch.io](https://itch.io/) (aceita jogos HTML5 e
    tem público próprio de jogos independentes);
  - enviar para portais de jogos de navegador, como CrazyGames e Poki (eles
    avaliam e, se aceitarem, hospedam o jogo para muito público);
  - postar em comunidades de jogos de navegador e de estratégia, como o
    r/WebGames do Reddit, comunidades brasileiras de jogos e servidores de
    Discord de estratégia;
  - um vídeo curto mostrando uma partida no Mundo XL, com o link na
    descrição.
- Para conferir: [Teste de pesquisa aprimorada](https://search.google.com/test/rich-results)
  (dados estruturados), [validador de schema.org](https://validator.schema.org/)
  e a Inspeção de URL do Search Console, que mostra a página como o Google a
  renderiza.

## Fontes consultadas

- Google Search Central: [noções básicas de SEO para JavaScript](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)
  e [dados estruturados de app de software](https://developers.google.com/search/docs/appearance/structured-data/software-app)
  (o tipo `VideoGame` sozinho não gera resultado aprimorado; precisa vir junto
  de outro tipo, como `WebApplication`).
- [schema.org/VideoGame](https://schema.org/VideoGame).
- Discussões sobre `robots.txt` e sitemap em sites de projeto do GitHub Pages:
  [comunidade do GitHub](https://github.com/orgs/community/discussions/64865),
  [DEV Community](https://dev.to/stankukucka/google-search-console-cant-fetch-sitemap-on-github-pages-31kn).
- llms.txt: [Search Engine Land](https://searchengineland.com/llms-txt-proposed-standard-453676)
  (proposta sem adoção confirmada pelo Google).
