import { mkdir, readFile, writeFile, rename, rm, copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { escapeHtml as escape, renderCopy } from './202612172110_markdown.mjs';
import sharp from 'sharp';
const readerFiles = [
  'scripts/inline-book.css', 'scripts/inline-book.js', 'scripts/inline-foldout.js',
  'scripts/paper-sound.js', 'vendor/paper-flipbook/renderer.js', 'vendor/paper-flipbook/LICENSE',
  ...[1, 2, 3].map(n => `resource/audio/book/page-turn-${n}.m4a`)
];
import { hash, list, media } from './202612182328_media.mjs';
import { siteFonts, localPayloads } from './202612172134_static.mjs';

process.chdir(join(import.meta.dirname, '..'));
const output = 'build/site';
const root = 'resource/image';
const { asset, project } = media(output);
const template = await readFile('src/202612182328_layout.html', 'utf8');
const brand = 'RedBencH(Anjie)';
const cities = ['changsha', 'zhuzhou'];
// The gallery spans 94.4vw. Images fill 94% of a mobile tile and 90% elsewhere.
const cardSize = '(max-width: 768px) 88.74vw, (pointer: coarse) and (max-height: 540px) 88.74vw, 28.32vw';

await rm(output, { recursive: true, force: true });
await mkdir(join(output, 'assets'), { recursive: true });
const style = await readFile('src/202612182335_site.css', 'utf8');
await copyFile('src/202612162218_local.js', join(output, 'local.js'));
const js = await asset('site.js', await readFile('src/202612182328_site.js'));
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
  const description = item?.description || '安杰的设计作品集';
  const canonical = new URL(route, 'https://redbench.art/').href;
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
    `<link rel="stylesheet" href="${css}">`,
    `<script defer src="${js}"></script>`
  ].filter(Boolean).join('\n  ');
  const cityNav = cities.includes(active)
    ? `<a class="city" href="${active}" data-nav="${active}">${active.toUpperCase()}</a>` : '';
  const html = template.replace(/<title>.*?<\/title>/, () => `<title>${escape(title)}</title>`)
    .replace('<!-- city navigation -->', cityNav)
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
  return `<a class="tile" href="${escape(item.route)}" target="_blank" rel="noopener" aria-description="在新标签页打开">${cover}${title}</a>`;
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
  const slug = match[2].replace(/\s+/gu, '').toLowerCase();
  if (!slug || slug === '.' || slug === '..' || /[?#%]/.test(slug)) throw new Error(`作品网址无效 ${folder}`);
  const route = 'work/' + slug;
  if (works.some(w => w.route === route)) throw new Error(`作品网址重复 ${folder} (/${route})`);
  const photoBackground = match[2] === '不工咖啡' ? '#ffffff' : undefined;
  const item = { id: match[1], name: match[2], route, ...await project(join(root, folder), {photoBackground}) };
  works.push(item);
  console.log(folder, item.photos.length, 'media', item.book ? '+ reader' : '');
}
// Higher folder numbers are newer. Keep the grid and works.json in the same order.
works.sort((a, b) => Number(b.id) - Number(a.id));
const info = { name: 'INFO', ...await project(join(root, 'info'), {standalone: true}) };
const places = [];
for (const route of cities) {
  const folder = route + '(place)';
  // Zhuzhou's text file currently has the same name as its folder and no extension.
  const content = await project(join(root, 'other', folder), {
    standalone: true, contentFiles: [route + '.md', folder + '.md', folder]
  });
  if (!content.markdown.trim() && !content.photos.length) throw new Error(`城市页面缺少内容 ${folder}`);
  places.push({ name: route.toUpperCase(), route, ...content });
}
const items = [...works, info, ...places];
items.forEach(renderCopy);
const fonts = await siteFonts(items, output, asset);
const css = await asset('site.css', fonts.shared + '\n' + style);
for (const item of works) await page(item.route, 'work', await article(item), item);
await page('', 'home');
await page('work', 'work', `<div class="grid">${works.map(tile).join('\n')}</div>`);
await page('info', 'info', await article(info), info);
for (const place of places) await page(place.route, place.route, await article(place), place);
await localPayloads(output);

// Export the same ordered data as the static pages. No runtime JSON fetch.
function catalogEntry(item) {
  return {
    id: item.id || 'info', name: item.name, sort: item.sort,
    href: item.route || 'info',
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
