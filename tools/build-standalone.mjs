import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = path.join(projectRoot, 'docs');
const gameRoot = path.join(webRoot, 'billiards');
const movie = JSON.parse(await readFile(path.join(gameRoot, 'data/movie.json'), 'utf8'));
const dataUrl = (mime, bytes) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;

movie.atlases = await Promise.all(movie.atlases.map(async (assetPath) =>
  dataUrl('image/webp', await readFile(path.join(gameRoot, assetPath)))));
for (const member of Object.values(movie.members)) {
  if (member.file) member.file = dataUrl('audio/wav', await readFile(path.join(gameRoot, member.file)));
}

const modules = [
  'js/lingo.js',
  'js/detmath.js',
  'js/input.js',
  'js/director.js',
  'billiards/js/game.js',
  'billiards/js/runtime.js',
  'billiards/js/ai-difficulty.js',
  'billiards/js/hd-art.js',
  'billiards/js/hd-logos.js',
  'billiards/js/hd-table-frame.js',
  'billiards/js/hd-balls.js',
  'billiards/js/hd-source-art.js',
  'billiards/js/hd-imagegen.js',
  'billiards/js/hd-components.js',
  'billiards/js/hd-ui.js',
  'billiards/js/hd-title.js',
  'billiards/js/hd-display.js',
  'billiards/js/main.js',
  'billiards/local.js',
];
const imports = {};
for (const modulePath of modules) {
  let source = await readFile(path.join(webRoot, modulePath), 'utf8');
  if (modulePath === 'billiards/js/hd-imagegen.js') {
    for (const asset of source.matchAll(/(['"])(assets\/hd-menu\/[A-Za-z0-9._-]+\.png)\1/g)) {
      const image = dataUrl('image/png', await readFile(path.join(gameRoot, asset[2])));
      source = source.replace(asset[0], JSON.stringify(image));
    }
  }
  if (modulePath === 'billiards/js/main.js') {
    const movieLoad = "const movie = await (await fetch('data/movie.json', { cache: 'no-store' })).json();";
    const assetVersion = 'const v = `?v=${movie.build}`;';
    if (!source.includes(movieLoad) || !source.includes(assetVersion)) throw new Error('Game asset loader changed; review standalone build.');
    source = source.replace(movieLoad, `const movie = ${JSON.stringify(movie)};`).replace(assetVersion, "const v = ''; ");
  }
  source = source.replace(/(\bfrom\s+)(['"])([^'"\n]+)\2/g, (match, prefix, quote, specifier) => {
    let target = path.posix.normalize(path.posix.join(path.posix.dirname(modulePath), specifier));
    if (target === 'js/game.js') target = 'billiards/js/game.js';
    if (!modules.includes(target)) throw new Error(`Missing bundled import: ${target}`);
    return `${prefix}${quote}offline/${target}${quote}`;
  });
  imports[`offline/${modulePath}`] = dataUrl('text/javascript', source);
}

let html = await readFile(path.join(gameRoot, 'index.html'), 'utf8');
const css = await readFile(path.join(gameRoot, 'local.css'), 'utf8');
const icon = dataUrl('image/svg+xml', await readFile(path.join(webRoot, 'icon.svg')));
html = html
  .replace('<link rel="stylesheet" href="local.css">', `<style>${css}</style>`)
  .replace('href="../icon.svg"', `href="${icon}"`)
  .replace(/<script type="importmap">[\s\S]*?<\/script>/, `<script type="importmap">${JSON.stringify({ imports })}</script>`)
  .replace('<script type="module" src="js/main.js"></script>', '<script type="module">import "offline/billiards/js/main.js"; import "offline/billiards/local.js";</script>')
  .replace('<script type="module" src="local.js"></script>', '')
  .replace("script-src 'self' 'unsafe-inline';", "script-src 'self' 'unsafe-inline' data:;")
  .replace("connect-src 'self';", "connect-src 'self' data:;");

const output = path.join(projectRoot, 'dist');
await mkdir(output, { recursive: true });
const target = path.join(output, 'Play Billiards.html');
await writeFile(target, html);
process.stdout.write(`Standalone game: ${target}\n${Buffer.byteLength(html)} bytes; all modules, graphics, and audio embedded.\n`);
