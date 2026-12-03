import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// base './' keeps every asset path relative, so the same build works on
// GitHub Pages (sub-path), as a claude.ai Artifact and from a local folder.

/**
 * Endereço público do site, usado nas etiquetas para buscadores (canonical,
 * Open Graph, sitemap, robots). Ordem: SITE_URL definido no build; o domínio
 * de produção que a Vercel informa no build; o GitHub Pages do repositório.
 */
function siteUrl(): string {
  const env = process.env;
  const raw = env.SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://joaoplhrs.github.io/Dominatus/');
  return raw.endsWith('/') ? raw : `${raw}/`;
}

/** Páginas que entram no sitemap (relativas ao endereço do site). */
const PAGES = ['', 'sobre/'];

/**
 * Preenche %SITE_URL% e %BUILD_DATE% nas páginas, acrescenta as etiquetas de
 * verificação do Google Search Console e do Bing (se definidas no build) e
 * gera robots.txt e sitemap.xml com o endereço certo.
 */
function seo(): Plugin {
  const url = siteUrl();
  const today = new Date().toISOString().slice(0, 10);
  const verify: string[] = [];
  if (process.env.GOOGLE_SITE_VERIFICATION) verify.push(`<meta name="google-site-verification" content="${process.env.GOOGLE_SITE_VERIFICATION.trim()}" />`);
  if (process.env.BING_SITE_VERIFICATION) verify.push(`<meta name="msvalidate.01" content="${process.env.BING_SITE_VERIFICATION.trim()}" />`);
  return {
    name: 'dominatus-seo',
    transformIndexHtml(html) {
      let out = html.replaceAll('%SITE_URL%', url).replaceAll('%BUILD_DATE%', today);
      if (verify.length) out = out.replace('</head>', `    ${verify.join('\n    ')}\n  </head>`);
      return out;
    },
    generateBundle() {
      const sitemap = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...PAGES.map((p) => `  <url><loc>${url}${p}</loc><lastmod>${today}</lastmod></url>`),
        '</urlset>',
        '',
      ].join('\n');
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap });
      const robots = ['# Dominatus: tudo pode ser rastreado e indexado.', 'User-agent: *', 'Allow: /', '', `Sitemap: ${url}sitemap.xml`, ''].join('\n');
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots });
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source: llmsTxt(url) });
    },
  };
}

/** Resumo em Markdown para assistentes de IA (proposta llms.txt, llmstxt.org). */
function llmsTxt(url: string): string {
  return `# Dominatus

> Dominatus é um jogo de estratégia territorial em tempo real, grátis, que roda no navegador (computador e celular), em português do Brasil. O jogador escolhe uma capital num mapa real ou fictício, constrói, disputa fronteiras setor a setor e negocia alianças contra rivais controlados pelo computador ou contra outras pessoas online.

Fatos principais:

- Gênero: estratégia em tempo real, estratégia territorial (jogo de conquista de mapa).
- Preço: grátis, sem compras, anúncios nem cadastro. Não precisa instalar.
- Modos: Clássico (sozinho ou online); Ascensão (online), em que cada jogador escolhe uma entre três cartas de potência sorteadas de 16, como Coroa Imperial, Socialismo de Mercado, Talassocracia e Petroestado; e PaintWar (sozinho ou online), em que cada facção é uma tinta que nasce onde o jogador escolhe e avança célula a célula por cima das fronteiras, tomando a terra dos rivais aos poucos.
- Online: partida pública com qualquer pessoa ou sala privada com código de 6 dígitos; até 8 pessoas por sala, com bots completando as vagas.
- Mapas: 13, entre eles Mundo XL (1.828 territórios, com estados e províncias de cada país), Mundo, Europa, Ásia, África, Américas, Oceania, Oriente Médio, Sudeste Asiático e três mapas fictícios (Arquipélago, Mar Interior, Pangeia).
- Visual: o mapa inteiro é desenhado como um mosaico de pedra.

## Páginas

- [Jogar Dominatus](${url}): o jogo, direto no navegador.
- [Como jogar](${url}sobre/): regras, modos, as 16 potências do modo Ascensão, o PaintWar, mapas e perguntas frequentes.
`;
}

export default defineConfig({
  base: './',
  plugins: [react(), seo()],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        sobre: resolve(import.meta.dirname, 'sobre/index.html'),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
