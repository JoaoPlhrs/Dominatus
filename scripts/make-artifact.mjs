#!/usr/bin/env node
// Converte o build do Vite (dist/) numa página publicável como Artifact do
// claude.ai, sem mudar nada no jogo.
//
//   npm run build:artifact
//
// O Artifact envolve a página num esqueleto <!doctype html><head><body>, então
// a página vira um fragmento: <title>, fontes do Google Fonts, <style> com o
// CSS do build, a tela de abertura (#root) e o script do jogo. O JavaScript e
// os mapas são publicados ao lado da página, nos mesmos caminhos relativos do
// build; artifact/files.json lista o par "caminho publicado -> arquivo local".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'artifact');

function fail(msg) {
  console.error(`[artifact] ${msg}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(DIST, 'index.html'))) fail('dist/index.html não existe. Rode "npm run build" antes.');
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');

const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? fail('<title> não encontrado.');
const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
const fontTags = [...html.matchAll(/<link[^>]+fonts\.(?:googleapis|gstatic)\.com[^>]*>/g)].map((m) => m[0]);
const cssFiles = [...html.matchAll(/<link rel="stylesheet"[^>]*href="(?:\.\/)?(assets\/[^"]+\.css)"[^>]*>/g)].map((m) => m[1]);
const jsFiles = [...html.matchAll(/<script type="module"[^>]*src="(?:\.\/)?(assets\/[^"]+\.js)"[^>]*><\/script>/g)].map((m) => m[1]);
const body = html.match(/<body>([\s\S]*)<\/body>/)?.[1] ?? fail('<body> não encontrado.');
const bodyContent = body.replace(/<script[\s\S]*?<\/script>/g, '').trim();
if (!jsFiles.length) fail('script do jogo não encontrado no build.');

let css = cssFiles.map((f) => fs.readFileSync(path.join(DIST, f), 'utf8')).join('\n');
// o CSS só pode usar data: URIs (o Artifact bloqueia imagens de outros lugares)
const external = [...css.matchAll(/url\((?!["']?data:)([^)]*)\)/g)].map((m) => m[1]);
if (external.length) fail(`o CSS referencia arquivos externos: ${external.join(', ')}`);
css = css.replace(/<\/style/gi, '<\\/style');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const page = [
  `<title>${title}</title>`,
  description ? `<meta name="description" content="${description}">` : '',
  ...fontTags,
  `<style>\n${css}\n</style>`,
  bodyContent,
  ...jsFiles.map((f) => `<script type="module" src="${f}"></script>`),
  '',
].filter((l) => l !== '').join('\n');
fs.writeFileSync(path.join(OUT, 'dominatus.html'), page);

// arquivos publicados ao lado da página: todos os scripts do build e os mapas
const files = {};
function copy(rel) {
  const from = path.join(DIST, rel);
  const to = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  files[rel.split(path.sep).join('/')] = path.relative(ROOT, to).split(path.sep).join('/');
}
for (const f of fs.readdirSync(path.join(DIST, 'assets'))) if (f.endsWith('.js')) copy(path.join('assets', f));
for (const f of fs.readdirSync(path.join(DIST, 'maps'))) if (f.endsWith('.json')) copy(path.join('maps', f));
fs.writeFileSync(path.join(OUT, 'files.json'), JSON.stringify(files, null, 2));

const kb = (n) => `${Math.round(n / 1024)} KB`;
let total = Buffer.byteLength(page);
for (const rel of Object.keys(files)) total += fs.statSync(path.join(OUT, rel)).size;
console.log(`[artifact] artifact/dominatus.html (${kb(Buffer.byteLength(page))}) + ${Object.keys(files).length} arquivos, ${kb(total)} no total`);
