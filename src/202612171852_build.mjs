import { mkdir, readFile, writeFile, rename, rm, copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import MarkdownIt from 'markdown-it';
import sharp from 'sharp';
const readerFiles = [
  'scripts/inline-book.css', 'scripts/inline-book.js', 'scripts/inline-foldout.js',
  'scripts/paper-sound.js', 'vendor/paper-flipbook/renderer.js', 'vendor/paper-flipbook/LICENSE',
  ...[1, 2, 3].map(n => `resource/audio/book/page-turn-${n}.m4a`)
];
import { hash, list, media } from './202612171852_media.mjs';
import { siteFonts, localPayloads } from './202612171852_static.mjs';

process.chdir(join(import.meta.dirname, '..'));
const output = 'build/site';
const root = 'resource/image';
const { asset, project } = media(output);
const md = new MarkdownIt({ html: false, breaks: true, linkify: true });
const escape = md.utils.escapeHtml;
const template = await readFile('src/202612171323_layout.html', 'utf8');
const brand = 'RedBencH(Anjie)';
// The gallery spans 94.4vw. Images fill 94% of a mobile tile and 90% elsewhere.
const cardSize = '(max-width: 600px) 44.37vw, 28.32vw';

await rm(output, { recursive: true, force: true });
await mkdir(join(output, 'assets'), { recursive: true });
const wordmark = await readFile('src/202612171313_RBA-Didot.svg');
const style = (await readFile('src/202612171323_site.css', 'utf8'))
  .replace('RBA-Didot.svg', 'data:image/svg+xml;base64,' + wordmark.toString('base64'));
await copyFile('src/202612162218_local.js', join(output, 'local.js'));
const js = await asset('site.js', await readFile('src/202612171323_site.js'));
const favicon = await asset('favicon.png', await sharp('resource/favicon/202612170022_红色板凳.webp')
  .resize(140, 140)
  .extend({ top: 20, bottom: 20, left: 20, right: 20, background: '#ffffff' })
  .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><circle cx="90" cy="90" r="90" fill="#fff"/></svg>'), blend: 'dest-in' }])
  .png().toBuffer());

let engine;
async function readerPath() {
  if (engine) return engine;
  const bytes = await Promise.all(readerFiles.map(file => readFile(join('reader', file))));
  engine = 'assets/reader-' + hash(Buffer.concat(bytes));
  for (const [i, file] of readerFiles.entries()) {
    const target = join(output, engine, file);
    await mkdir(dirname(target), {recursive:true});
    await writeFile(target, bytes[i]);
  }
  return engine;
}

async function page(route, active, content = '', item = null) {
  const title = [item?.name || (active !== 'home' ? active.toUpperCase() : ''), brand].filter(Boolean).join(' | ');
  const description = item?.markdown.trim().split(/\r?\n\s*\r?\n/).find(line => line.length > 45)
    ?.replace(/[*_#]/g, '').slice(0, 140) || '安杰的设计作品集';
  const canonical = new URL(route ? route + '/' : '', 'https://redbench.art/').href;
  const tags = [
    `<base href="${route ? '../'.repeat(route.split('/').length) : './'}">`,
    `<link rel="canonical" href="${escape(canonical)}">`,
    `<meta property="og:url" content="${escape(canonical)}">`,
    `<meta name="description" content="${escape(description)}">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    item?.cover && `<meta property="og:image" content="https://redbench.art/${item.cover.url}">`,
    `<link rel="icon" type="image/png" sizes="180x180" href="${favicon}">`,
    `<link rel="apple-touch-icon" href="${favicon}">`,
    item && `<link rel="stylesheet" href="${fonts.chinese}">`,
    item?.strong && `<link rel="stylesheet" href="${fonts.heavy}">`,
    item?.book && '<script defer src="local.js"></script>',
    item?.book && `<link rel="stylesheet" href="${engine}/scripts/inline-book.css">`,
    `<link rel="stylesheet" href="${css}">`,
    `<script defer src="${js}"></script>`
  ].filter(Boolean).join('\n  ');
  const html = template.replace(/<title>.*?<\/title>/, () => `<title>${escape(title)}</title>`)
    .replace(`data-nav="${active}"`, `data-nav="${active}" aria-current="page"`)
    .replace('<!-- assets -->', () => tags)
    .replace('<!-- content -->', () => content);
  await mkdir(join(output, route), { recursive: true });
  await writeFile(join(output, route, 'index.html'), html);
}

function image(picture, alt, sizes, attrs = '') {
  return `<img width="${picture.width}" height="${picture.height}" sizes="${sizes}" srcset="${picture.srcset}" src="${picture.url}" alt="${escape(alt)}" decoding="async" ${attrs}>`;
}

function tile(item, i) {
  const cover = image(item.cover, item.name, cardSize, i < 3 ? '' : 'loading="lazy"');
  const title = item.title ? `<template>${image(item.title, '', cardSize, 'class="alt" fetchpriority="low"')}</template>` : '';
  return `<a class="tile" href="${item.route}/index.html">${cover}${title}</a>`;
}

// Extract the actual emphasized characters, including links inside **…**.
function renderCopy(item) {
  const env = {};
  const tokens = md.parse(item.markdown, env);
  let depth = 0;
  item.strong = '';
  for (const block of tokens) {
    for (const token of block.children ?? []) {
      if (token.tag === 'strong') depth += token.nesting;
      else if (depth) item.strong += token.content;
    }
  }
  item.copy = md.renderer.render(tokens, md.options, env);
}

async function article(item) {
  const { copy } = item;
  const photos = item.photos.map((photo, i) => {
    const label = `${item.name} · ${i+1}`;
    if (photo.type === 'video') {
      return `<video controls playsinline preload="metadata" aria-label="${escape(label)}" src="${photo.url}"></video>`;
    }
    return image(photo, label, '(max-width: 1080px) 92vw, 1000px', 'loading="lazy"');
  }).join('\n');
  const book = item.book ? `<section data-manifest="${item.book.url}" data-title="${escape(item.name)}"
    data-engine="${await readerPath()}" style="--ratio:${item.book.ratio}"></section>` : '';
  return `<article aria-label="${escape(item.name)}">
    ${copy ? `<div class="copy">${copy}</div>` : ''}
    ${photos ? `<div class="photos">${photos}</div>` : ''}
    ${book}
    ${copy || photos || book ? '' : '<p class="placeholder">Coming soon</p>'}
  </article>`;
}

const works = [];
for (const folder of await list(root, true)) {
  const match = folder.match(/^(\d+)\s+(.+)$/);
  if (!match) continue;
  const route = 'work/' + match[2];
  if (works.some(w => w.route === route)) throw new Error(`作品名重复 ${folder}`);
  const item = { id: match[1], name: match[2], route, ...await project(join(root, folder)) };
  works.push(item);
  console.log(folder, item.photos.length, 'media', item.book ? '+ reader' : '');
}
const info = { name: 'INFO', ...await project(join(root, 'info'), true) };
const items = [...works, info];
items.forEach(renderCopy);
const fonts = await siteFonts(items, output, asset);
const css = await asset('site.css', fonts.latin + '\n' + style);
for (const item of works) await page(item.route, 'work', await article(item), item);
await page('', 'home');
await page('work', 'work', `<div class="grid">${works.map(tile).join('\n')}</div>`);
await page('info', 'info', await article(info), info);
await localPayloads(output);

// Export the same ordered data as the static pages. No runtime JSON fetch.
function catalogEntry(item) {
  return {
    id: item.id || 'info', name: item.name, sort: item.sort,
    href: (item.route || 'info') + '/index.html',
    cover: item.cover?.url, title: item.title?.url,
    content: item.markdown,
    photos: item.photos.map(photo => photo.url),
    book: item.book?.url
  };
}
const catalog = { works: works.map(catalogEntry), info: catalogEntry(info) };
await writeFile(join(output, 'works.json'), JSON.stringify(catalog, null, 2) + '\n');

// Leave the last working preview intact if conversion or validation fails.
await rm('dist', {recursive:true, force:true});
await rename(output, 'dist');
const home = await readFile('dist/index.html', 'utf8');
await writeFile('index.html', home.replace('<base href="./">', '<base href="./dist/">'));
console.log('Built dist/');
