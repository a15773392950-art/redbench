import { mkdir, readFile, writeFile, rename, rm, copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { escapeHtml as escape, renderCopy } from './202612172110_markdown.mjs';
import sharp from 'sharp';
const readerFiles = [
  'scripts/inline-book.css', 'scripts/inline-book.js', 'scripts/inline-foldout.js',
  'scripts/paper-sound.js', 'vendor/paper-flipbook/renderer.js', 'vendor/paper-flipbook/LICENSE',
  ...[1, 2, 3].map(n => `resource/audio/book/page-turn-${n}.m4a`)
];
import { hash, list, media } from './202612291517_media.mjs';
import { workLayout } from './202612272320_works.mjs';
import { groupInfoPhotos, infoLayout } from './202612192202_info.mjs';
import { siteFonts, localPayloads } from './202612172134_static.mjs';

process.chdir(join(import.meta.dirname, '..'));
const output = 'build/site';
const root = 'resource/image';
const { asset, project } = media(output);
const template = await readFile('src/202612201849_layout.html', 'utf8');
const brand = 'RedBencH(Anjie)';
const siteURL = 'https://redbench.art/';
const cities = ['changsha', 'zhuzhou'];

await rm(output, { recursive: true, force: true });
await mkdir(join(output, 'assets'), { recursive: true });
const style = await readFile('src/202612272320_site.css', 'utf8');
await copyFile('src/202612162218_local.js', join(output, 'local.js'));
const js = await asset('site.js', await readFile('src/202612291517_site.js'));
// Social cards keep PNG because some crawlers still do not accept WebP.
const workPreview = await asset('work.png', await sharp('resource/social/202612271205_works.webp').png().toBuffer());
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
  const title = [item?.name ?? (route === 'work' ? 'WORKS' : ''), brand].filter(Boolean).join(' | ');
  const description = item?.description || '安杰的设计作品集';
  const canonical = new URL(route, siteURL).href;
  const imageURL = new URL(item?.cover?.url ?? workPreview, siteURL).href;
  const imageAlt = item?.cover ? item.name + '作品封面' : 'RedBencH(Anjie) 的 WORKS 页面截图，按原比例错落排列的设计作品';
  const tags = [
    `<base href="${route ? '../'.repeat(route.split('/').length) : './'}">`,
    `<link rel="canonical" href="${escape(canonical)}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:url" content="${escape(canonical)}">`,
    `<meta name="description" content="${escape(description)}">`,
    `<meta property="og:title" content="${escape(title)}">`,
    `<meta property="og:description" content="${escape(description)}">`,
    `<meta property="og:image" content="${escape(imageURL)}">`,
    `<meta property="og:image:alt" content="${escape(imageAlt)}">`,
    !item?.cover && '<meta property="og:image:width" content="1200">',
    !item?.cover && '<meta property="og:image:height" content="600">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${escape(title)}">`,
    `<meta name="twitter:description" content="${escape(description)}">`,
    `<meta name="twitter:image" content="${escape(imageURL)}">`,
    `<meta name="twitter:image:alt" content="${escape(imageAlt)}">`,
    `<link rel="icon" type="image/png" sizes="180x180" href="${favicon}">`,
    `<link rel="apple-touch-icon" href="${favicon}">`,
    item && `<link rel="stylesheet" href="${fonts.chinese}">`,
    item?.strong && `<link rel="stylesheet" href="${fonts.heavy}">`,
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

function tile(item, i, { style, sizes }) {
  const cover = image(item.cover, item.name, sizes, i < 3 ? '' : 'loading="lazy"');
  const title = item.title ? `<template>${image(item.title, '', sizes, 'class="alt" fetchpriority="low"')}</template>` : '';
  return `<a class="tile" href="${escape(item.route)}" target="_blank" rel="noopener" style="${style}" aria-description="在新标签页打开">${cover}${title}</a>`;
}

function video(photo, label, style = '') {
  const poster = photo.poster ? ` poster="${photo.poster}" width="${photo.width}" height="${photo.height}"` : '';
  return `<video${style ? ' style="' + style + '"' : ''} controls playsinline preload="metadata" aria-label="${escape(label)}" src="${photo.url}"${poster}></video>`;
}

function articlePhotos(item) {
  const photos = item.photos.map((photo, i) => {
    const label = `${item.name} · ${i+1}`;
    if (photo.type === 'video') return video(photo, label);
    return image(photo, label, '(max-width: 1080px) 92vw, 1000px', 'loading="lazy"');
  }).join('\n');
  return photos && `<div class="photos">${photos}</div>`;
}

function infoGallery(groups) {
  if (!groups.length) return '';
  let index = 0;
  const cells = infoLayout(groups).map(({ style, frames }) => {
    const pictures = frames.map(({ photo, style }) => {
      const label = `INFO · ${++index}`;
      if (photo.type === 'video') return video(photo, label, style);
      const thumb = image(photo, label, 'auto, (max-width: 600px) 46vw, (max-width: 1000px) 32vw, 24vw', 'loading="lazy"');
      return `<button type="button" style="${style}" aria-label="放大照片 ${index}" aria-haspopup="dialog">${thumb}</button>`;
    }).join('\n');
    return `<figure style="${style}">${pictures}</figure>`;
  });
  return `<div class="info-gallery">${cells.join('\n')}</div>
    <dialog class="info-viewer" aria-label="照片预览" autofocus><button type="button" aria-label="关闭预览">×</button></dialog>`;
}

async function article(item) {
  const { copy } = item;
  const photos = item.groups ? infoGallery(item.groups) : articlePhotos(item);
  const book = item.book ? `<section data-manifest="${item.book.url}" data-title="${escape(item.name)}"
    data-engine="${await readerPath()}" data-first-page="${item.book.firstPage}" style="--ratio:${item.book.ratio}"></section>` : '';
  return `<article aria-label="${escape(item.name)}">
    ${copy ? `<div class="copy">${copy}</div>` : ''}
    ${photos}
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
// Higher folder numbers are newer. Keep the gallery and works.json in the same order.
works.sort((a, b) => Number(b.id) - Number(a.id));
const info = { name: 'INFO', ...await project(join(root, 'info'), {standalone: true}) };
info.groups = groupInfoPhotos(info.photos);
info.photos = info.groups.flatMap(group => group.photos);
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
for (const item of works) await page(item.route, item.route, await article(item), item);
await page('', 'home');
const layout = workLayout(works);
await page('work', 'work', `<div class="works">${works.map((item, i) => tile(item, i, layout[i])).join('\n')}</div>`);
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
    photoGroups: item.groups?.map(({ slot, photos }) => ({ slot, photos: photos.map(photo => photo.url) })),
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
