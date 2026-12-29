import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import { masonry } from './202612272320_works.mjs';
import { groupInfoPhotos } from './202612192202_info.mjs';

const text = file => readFile(join('dist', file), 'utf8');
const json = async file => JSON.parse(await text(file));
const html = route => text(join(route, 'index.html'));
const exists = file => access(join('dist', file));
const cities = ['changsha', 'zhuzhou'];
const offline = async file => {
  await exists(file);
  await exists(file + '.local.js');
};

test('root index is ready to open and both fonts use local bold files', async () => {
  const root = await readFile('index.html', 'utf8');
  assert.equal(root, (await html('')).replace('<base href="./">', '<base href="./dist/">'));
  const page = await html('info');
  const styles = await Promise.all([...page.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map(m => text(m[1])));
  const faces = styles.flatMap(css => css.match(/@font-face\s*\{[^}]*\}/g) ?? []);
  for (const name of ['Google Sans', 'Google Sans 18', 'HarmonyOS Sans']) {
    const bold = faces.find(face => face.includes(`"${name}"`) && /font-weight:\s*700\b/.test(face));
    assert.ok(bold?.includes('data:font/woff2;base64,'), `Missing local ${name} Bold`);
  }
  for (const face of faces) {
    assert.match(face, /font-display:block;.*src:url\("data:font\/woff2;base64,/);
    assert.doesNotMatch(face, /local\(/);
  }
});

test('home is text-only, navigation and footer are shared', async () => {
  for (const [route, nav] of [['', 'home'], ['work', 'work'], ['info', 'info']]) {
    const page = await html(route);
    assert.equal(page.match(/aria-current="page"/g)?.length, 1);
    assert.ok(page.includes(`data-nav="${nav}" aria-current="page"`));
    assert.doesNotMatch(page, /class="archive"|四次进入旧版|portfolio\.redbench\.art/);
    if (!route) {
      assert.match(page, /<main><\/main>/);
      assert.doesNotMatch(page, /<img|\/archive\/|\.webp|reader-/);
    }
  }
});

test('WORKS is current on the gallery only, not on individual works', async () => {
  assert.match(await html('work'), /data-nav="work" aria-current="page"/);
  for (const { href } of (await json('works.json')).works) {
    const nav = (await html(href)).match(/<nav\b[\s\S]*?<\/nav>/)[0];
    assert.match(nav, /href="work" data-nav="work"/, href);
    assert.doesNotMatch(nav, /aria-current/, href);
  }
});

test('X cards use the WORK screenshot by default and retain individual project covers', async () => {
  const { works } = await json('works.json');
  const preview = (await html('')).match(/name="twitter:image" content="([^"]+)"/)[1];
  assert.match(preview, /^https:\/\/redbench\.art\/assets\/[a-f0-9]+-work\.png$/);
  const bytes = await readFile(join('dist', new URL(preview).pathname));
  const { width, height, format } = await sharp(bytes).metadata();
  assert.deepEqual([width, height, format], [1200, 600, 'png']);
  assert.ok(bytes.length < 5_000_000);
  for (const route of ['', 'work', 'info', ...cities, ...works.map(w => w.href)]) {
    const head = (await html(route)).split('</head>')[0];
    const cover = works.find(w => w.href === route)?.cover;
    const expected = cover ? new URL(cover, 'https://redbench.art/').href : preview;
    assert.ok(head.includes('name="twitter:card" content="summary_large_image"'), route);
    assert.ok(head.includes(`name="twitter:image" content="${expected}"`), route);
    assert.ok(head.includes(`property="og:image" content="${expected}"`), route);
    assert.match(head, /name="twitter:image:alt" content="[^"]+"/);
  }
});

test('cities are linked in the footer only and keep their single-column photos', async () => {
  const { works } = await json('works.json');
  for (const route of ['', 'work', 'info', ...works.map(w => w.href), ...cities]) {
    const page = await html(route);
    const places = page.match(/<div class="places">([\s\S]*?)<\/div>/)[1];
    const links = [...places.matchAll(/<a href="([^"]+)">(.*?)<\/a>/g)];
    assert.deepEqual(links.map(m => m[1]), cities);
    assert.deepEqual(links.map(m => m[2].replace(/<\/?span>/g, '')), ['Changsha, Hunan, China', 'Zhuzhou, Hunan, China']);
    const nav = page.match(/<nav\b[\s\S]*?<\/nav>/)[0];
    assert.deepEqual([...nav.matchAll(/data-nav="([^"]+)"/g)].map(m => m[1]), ['home', 'work', 'info']);
    assert.doesNotMatch(nav, /changsha|zhuzhou/i);
    if (!cities.includes(route)) continue;
    assert.doesNotMatch(nav, /aria-current/);
    const folder = join('resource/image/other', route + '(place)');
    const photos = (await readdir(join(folder, 'photo'))).filter(file => /\.(webp|png|jpe?g|avif|gif)$/i.test(file));
    assert.match(page, /class="copy">[\s\S]+lang="zh-CN"[\s\S]+lang="en"/);
    const gallery = page.match(/<div class="photos">([\s\S]*?)<\/div>/)?.[1] || '';
    assert.equal(gallery.match(/<img /g)?.length, photos.length);
    assert.equal(gallery.match(/sizes="\(max-width: 1080px\) 92vw, 1000px"/g)?.length, photos.length);
  }
});

test('coffee gallery images retain transparency while detail photos have a white backing', async () => {
  const coffee = (await json('works.json')).works.find(w => w.name === '不工咖啡');
  const grid = await html('work');
  const tile = grid.split('class="tile" href="' + coffee.href + '"')[1].split('</a>')[0];
  const detail = await html(coffee.href);
  for (const [section, transparent] of [[tile, true], [detail, false]]) {
    const sets = [...section.matchAll(/srcset="([^"]+)"/g)];
    assert.equal(sets.length, transparent ? 2 : coffee.photos.length);
    for (const [, set] of sets) {
      for (const variant of set.split(', ')) {
        const file = variant.split(' ')[0];
        assert.equal((await sharp(join('dist', file)).metadata()).hasAlpha, transparent, file);
      }
    }
  }
});

test('only the footer wordmark uses the embedded three-letter RBA Regular subset', async () => {
  const {works, info} = await json('works.json');
  for (const file of ['', 'work', info.href, ...cities, ...works.map(w => w.href)]) {
    const page = await html(file);
    assert.equal(page.match(/class="signature"/g)?.length, 1, file);
    assert.match(page, /<footer>\s*<div class="signature" role="img" aria-label="RBA">RBA<\/div>/);
  }
  const css = await text((await html('')).match(/href="([^"]+-site.css)"/)[1]);
  assert.doesNotMatch(css, /Didot|\.signature::before|\.signature\s+span/);
  assert.match(css, /\.signature,[^{]*\{[^}]*font-kerning: normal;\s*font-feature-settings: "kern" 1;[^}]*letter-spacing: normal;/);
  assert.match(css, /footer \.signature\s*\{\s*font-family:\s*"RBA", serif !important;\s*font-weight: 400;/);
  assert.equal(css.match(/"RBA"/g)?.length, 2, 'one face and one scoped declaration');
  const encoded = css.match(/font-family:"RBA";font-style:normal;font-weight:400;[^}]*base64,([^"]+)/)?.[1];
  assert.ok(encoded);
  const font = Buffer.from(encoded, 'base64');
  assert.deepEqual(font, await readFile('resource/fonts/202612251223_RBA-Regular.woff2'));
  // The published subset contains exactly the three wordmark glyphs and keeps their kerning.
  const sfnt = await subsetFont(font, undefined, { targetFormat:'sfnt', keepAllGlyphs:true });
  assert.deepEqual(sfnt, await subsetFont(font, 'RBA', { targetFormat:'sfnt' }));
  assert.ok(sfnt.includes('GPOS') && sfnt.includes('kern'));
  // hb-subset drops COLR/CPAL in the sfnt output above, so decode the raw
  // WOFF2 to confirm the published file keeps the red R/B color glyphs.
  assert.equal(font.toString('latin1', 0, 4), 'wOF2');
  const {convert} = await import('fontverter');
  const decoded = await convert(font, 'sfnt', 'woff2');
  const table = tag => {
    for (let i = 0; i < decoded.readUInt16BE(4); i++) {
      const entry = 12 + i * 16;
      if (decoded.toString('latin1', entry, entry + 4) === tag) return decoded.readUInt32BE(entry + 8);
    }
    throw new Error(`missing ${tag} table`);
  };
  const colr = table('COLR');
  const cpal = table('CPAL');
  assert.equal(decoded.readUInt16BE(colr), 0, 'COLR v0');
  assert.equal(decoded.readUInt16BE(colr + 2), 2, 'R and B have color layers');
  assert.equal(decoded.readUInt16BE(cpal), 0, 'CPAL v0');
  assert.equal(decoded.readUInt32BE(cpal + decoded.readUInt32BE(cpal + 8)), 0x0000ffff, 'palette is pure red');
});

test('published Google Sans faces retain kerning and optical sizing', async () => {
  const files = (await readdir('dist/assets')).filter(file => /-(site|heavy)\.css$/.test(file));
  for (const file of files) {
    const css = await text('assets/' + file);
    if (file.endsWith('-site.css')) {
      assert.ok(css.includes('font-kerning: normal'));
      assert.ok(css.includes('font-optical-sizing: auto'));
    }
    for (const name of ['Google Sans', 'Google Sans 18']) {
      const face = css.split('\n').find(line => line.includes(`font-family:"${name}";`));
      const data = face?.match(/base64,([^"]+)/)?.[1];
      assert.ok(data, file + ' missing ' + name);
      const font = await subsetFont(Buffer.from(data, 'base64'), undefined, {
        targetFormat: 'sfnt', keepAllGlyphs: true
      });
      for (const tag of ['GPOS', 'kern']) assert.ok(font.includes(tag), file + ' missing ' + tag);
      assert.equal(font.includes('fvar'), name === 'Google Sans');
      if (name === 'Google Sans') assert.ok(font.includes('opsz'));
    }
  }
});

test('every page uses the red stool favicon', async () => {
  const home = await html('');
  const src = home.match(/<link rel="icon" type="image\/png" sizes="180x180" href="([^"]+)">/)?.[1];
  assert.ok(src);
  assert.match(src, /^assets\/[\w-]+\.png$/);
  assert.doesNotMatch(home, /rel="icon" href="data:,/);
  for (const route of ['', 'work', 'info']) {
    assert.ok((await html(route)).includes(`href="${src}"`), route);
  }
  const info = await sharp(join('dist', src)).metadata();
  assert.equal(info.format, 'png');
  assert.equal(info.width, 180);
  assert.equal(info.height, 180);
  assert.ok(info.hasAlpha);
  const { data, info: raw } = await sharp(join('dist', src)).raw().toBuffer({ resolveWithObject: true });
  const alpha = (x, y) => data[(y * raw.width + x) * raw.channels + 3];
  for (const [x, y] of [[1, 1], [178, 1], [1, 178], [178, 178]]) assert.equal(alpha(x, y), 0);
  assert.equal(alpha(90, 90), 255);
  let red = 0;
  for (let i = 0; i < data.length; i += raw.channels) {
    if (data[i] > 120 && data[i] > data[i + 1] * 2 && data[i] > data[i + 2] * 2) red++;
  }
  assert.ok(red / (raw.width * raw.height) > 0.2, 'favicon should be predominantly red');
});

test('WORKS fills the shortest column and keeps mixed aspect ratios apart', () => {
  const works = [1.72, .66, 1.5, 1.92, 1.5, 1, .5, 2.6, 1, 1, 1, .75, .4, 1.3, 1.6, 2.2]
    .map(width => ({ cover: {width, height: 1} }));
  for (const n of [2, 3]) {
    const cards = masonry(works, n);
    const rects = cards.map(({left, top, width}, i) => ({
      left, top, right: left + width, bottom: top + width / works[i].cover.width
    }));
    assert.equal(rects.filter(r => r.top === 0).length, n);
    assert.notEqual(rects[n].top, rects[n+1].top);
    const gap = rects[n].top - Math.min(...rects.slice(0, n).map(r => r.bottom));
    assert.ok(gap > 0);
    const heights = Array(n).fill(0);
    for (const [i, r] of rects.entries()) {
      assert.ok(0 <= r.left && r.left < r.right && r.right <= 1);
      assert.ok(Math.abs(r.top - Math.min(...heights)) < 1e-6);
      heights[heights.indexOf(Math.min(...heights))] = r.bottom + gap;
      for (const other of rects.slice(0, i)) {
        assert.ok(r.left >= other.right || r.right <= other.left || r.top >= other.bottom);
      }
    }
  }
});

test('WORKS varies similar covers without letting a portrait dwarf a landscape', () => {
  const ratios = [1.72, 2/3, 2/3, 1.5, 1.93, 1.5, 1];
  const works = ratios.map(width => ({ cover: {width, height: 1} }));
  for (const columns of [2, 3]) {
    const cards = masonry(works, columns);
    const areas = cards.map(({width}, i) => width ** 2 / ratios[i]);
    assert.ok(Math.max(...areas) / Math.min(...areas) < 1.8);
    assert.ok(Math.abs(cards[1].width - cards[2].width) > .01);
    assert.ok(new Set(cards.map(({width}) => width.toFixed(2))).size >= 4);
  }
});

test('WORKS uses one row per work on phones, including landscape touch screens', async () => {
  const grid = await html('work');
  const css = await text(grid.match(/href="([^"]+-site.css)"/)[1]);
  assert.match(css, /\.works\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.tile\s*\{[^}]*width: var\(--w3\);[^}]*margin: var\(--m3\)/);
  const mobile = css.match(/@media \(max-width: 768px\), \(pointer: coarse\) and \(max-height: 540px\)\s*\{([^@]*)/)[1];
  assert.match(mobile, /\.works\s*\{[^}]*margin: 0 2\.8vw/);
  assert.match(mobile, /\.tile\s*\{[^}]*grid-area: auto;[^}]*width: 100%;[^}]*margin: 0;[^}]*aspect-ratio: 1;/);
  assert.match(mobile, /\.tile img\s*\{[^}]*width: 94%;[^}]*height: 94%;[^}]*object-fit: contain;/);
  assert.match(mobile, /article \[data-manifest\]\s*\{\s*display: none/);
  assert.match(css, /@media \(pointer: coarse\) and \(orientation: landscape\) and \(max-height: 540px\)[^@]*\.tile\s*\{[^}]*height: 76svh/);
});

test('WORKS cover and title sizes match the phone row and desktop masonry widths', async () => {
  const grid = await html('work');
  const tiles = [...grid.matchAll(/<a class="tile"[^>]*style="([^"]+)"[^>]*>(.*?)<\/a>/g)];
  assert.equal(tiles.length, (await json('works.json')).works.length);
  for (const [, style, body] of tiles) {
    const wide = parseFloat(style.match(/--w3:([\d.]+)%/)[1]);
    assert.doesNotMatch(style, /--[wm]2:/);
    const images = [...body.matchAll(/<img [^>]*sizes="([^"]+)"/g)];
    assert.equal(images.length, body.includes('<template>') ? 2 : 1);
    for (const [, sizes] of images) {
      const [, phone, landscape, desktop] = sizes.match(/^\(max-width: 768px\) ([\d.]+)vw, \(pointer: coarse\) and \(max-height: 540px\) ([\d.]+)vw, ([\d.]+)vw$/);
      assert.equal(Number(phone), 88.736);
      assert.equal(landscape, phone);
      assert.ok(Math.abs(desktop - wide * .99) < .001);
    }
  }
});

test('video posters decode as WebP and reserve the matching aspect ratio', async () => {
  for (const item of (await json('works.json')).works) {
    const page = await html(item.href);
    for (const [, source, poster, w, h] of page.matchAll(/<video [^>]*src="([^"]+)" poster="([^"]+)" width="(\d+)" height="(\d+)"/g)) {
      assert.ok(item.photos.includes(source));
      assert.ok(!item.photos.includes(poster));
      const {format, width, height} = await sharp(join('dist', poster)).metadata();
      assert.deepEqual([format, width, height], ['webp', Number(w), Number(h)]);
    }
  }
});

test('each work opens separately while main navigation stays in the same tab', async () => {
  const grid = await html('work');
  const links = grid.match(/<a class="tile"[^>]*>/g) ?? [];
  assert.equal(links.length, (await json('works.json')).works.length);
  for (const link of links) {
    assert.match(link, /target="_blank"/);
    assert.match(link, /rel="noopener"/);
  }
  const navigation = grid.match(/<nav\b[\s\S]*?<\/nav>/)[0];
  assert.doesNotMatch(navigation, /target="_blank"/);
});

test('public links and canonical URLs use clean paths while preserving display names', async () => {
  const { works, info } = await json('works.json');
  assert.equal(info.href, 'info');
  for (const work of works) {
    assert.equal(work.href, 'work/' + work.name.toLowerCase().replace(/\s+/gu, ''));
  }
  for (const route of ['', 'work', info.href, ...cities, ...works.map(w => w.href)]) {
    const page = await html(route);
    const canonical = new URL(route, 'https://redbench.art/').href;
    assert.ok(page.includes(`rel="canonical" href="${canonical}"`));
    assert.ok(page.includes(`property="og:url" content="${canonical}"`));
    assert.doesNotMatch(page, /<a [^>]*href="[^"]*index\.html"/);
    for (const [nav, href] of [['home', './'], ['work', 'work'], ['info', 'info']]) {
      assert.ok(page.includes(`href="${href}" data-nav="${nav}"`));
    }
  }
  const config = JSON.parse(await readFile('vercel.json', 'utf8'));
  assert.equal(config.cleanUrls, true);
  assert.equal(config.trailingSlash, false);
  assert.ok(config.redirects.some(r => r.source.startsWith('/work/Brand%20Party') && r.destination === '/work/brandparty'));
});

test('only pages with strong text load distinct 900 faces for both scripts', async () => {
  const { works } = await json('works.json');
  for (const route of ['', 'work', 'info', ...works.map(w => w.href)]) {
    const page = await html(route);
    const heavy = page.match(/href="([^"]+-heavy.css)"/)?.[1];
    assert.equal(Boolean(heavy), page.includes('<strong>'), route);
    if (!heavy) continue;
    const css = await text(page.match(/href="([^"]+-site.css)"/)[1]);
    assert.ok(/\.copy strong\s*\{\s*font-weight:\s*900/.test(css));
    const faces = await text(heavy);
    for (const family of ['Google Sans', 'Google Sans 18', 'HarmonyOS Sans']) {
      const rule = faces.split('\n').find(face => face.includes(`font-family:"${family}"`));
      if (family === "HarmonyOS Sans" && !/<strong>[^<]*[\u3400-\u9fff]/u.test(page)) continue;
      assert.ok(rule?.includes('font-weight:900') && rule.includes('base64,d09GMg'), family);
    }
  }
});

test('INFO groups numbered files by slot, then numeric position, keeping other files separate', () => {
  const files = ['10.jpg', '1 10.jpg', '2 1.png', '1  2.webp', '1.jpg', 'note.jpg', 'other.jpg'];
  const groups = groupInfoPhotos(files.map(filename => ({ filename })));
  assert.deepEqual(groups.map(group => group.slot), [1, 2, 10, null, null]);
  assert.deepEqual(groups.map(group => group.photos.map(photo => photo.filename)), [
    ['1.jpg', '1  2.webp', '1 10.jpg'], ['2 1.png'], ['10.jpg'], ['note.jpg'], ['other.jpg']
  ]);
});

test('only INFO exposes the image viewer and each cell follows the catalog stacking order', async () => {
  const { works, info } = await json('works.json');
  for (const route of ['', 'work', ...cities, ...works.map(w => w.href)]) {
    assert.doesNotMatch(await html(route), /info-gallery|info-viewer|aria-haspopup="dialog"/);
  }
  const page = await html('info');
  assert.deepEqual(info.photoGroups.flatMap(group => group.photos), info.photos);
  if (!info.photos.length) return;
  assert.match(page, /<dialog class="info-viewer"/);
  const gallery = page.match(/<div class="info-gallery">([\s\S]*?)<\/div>/)[1];
  const cells = [...gallery.matchAll(/<figure [^>]*>([\s\S]*?)<\/figure>/g)];
  assert.equal(cells.length, info.photoGroups.length);
  for (const [i, [, cell]] of cells.entries()) {
    const { photos } = info.photoGroups[i];
    assert.deepEqual([...cell.matchAll(/\ssrc="([^"]+)"/g)].map(m => m[1]), photos);
    const buttons = [...cell.matchAll(/<button [^>]*z-index:(\d+)"[^>]*aria-haspopup="dialog"><img /g)];
    assert.deepEqual(buttons.map(m => Number(m[1])), photos.filter(url => url.endsWith('.webp')).map((_, j) => photos.length - j));
  }
});

test('works.json matches the published gallery, including ordered video and INFO assets', async () => {
  const { works, info } = await json('works.json');
  const grid = await html('work');
  assert.deepEqual(works.map(w => w.href), [...grid.matchAll(/class="tile" href="([^"]+)"/g)].map(m => m[1]));
  for (const item of [...works, info]) {
    const page = await html(item.href);
    const folder = join('resource/image', item === info ? 'info' : item.id + ' ' + item.name);
    const files = await readdir(folder);
    if (files.includes('content.md')) assert.equal(item.content, await readFile(join(folder, 'content.md'), 'utf8'));
    if (files.includes('sort.md') && item !== info) assert.equal(item.sort, (await readFile(join(folder, 'sort.md'), 'utf8')).trim());
    if (item !== info) {
      assert.ok(grid.includes(`src="${item.cover}"`));
      if (item.title) assert.ok(grid.includes(`src="${item.title}"`));
    }
    const gallery = page.match(/<div class="(?:photos|info-gallery)">([\s\S]*?)<\/div>/)?.[1] || '';
    assert.deepEqual([...gallery.matchAll(/\ssrc="([^"]+)"/g)].map(m => m[1]), item.photos);
    for (const asset of [item.cover, item.title, ...item.photos].filter(Boolean)) {
      assert.match(asset, /^assets\/[\w-]+\.(webp|mp4)$/);
      await exists(asset);
    }
    assert.equal(item.book, page.match(/data-manifest="([^"]+)"/)?.[1]);
  }
});

test('each gallery item opens a self-contained page with working responsive assets', async () => {
  const grid = await html('work');
  const routes = Array.from(grid.matchAll(/class="tile" href="([^"]+)"/g), m => m[1]);
  const folders = (await readdir('resource/image')).filter(name => /^\d+\s/.test(name))
    .sort((a,b) => parseInt(b) - parseInt(a));
  assert.deepEqual(routes, folders.map(name => 'work/' + name.replace(/^\d+\s+/, '').replace(/\s+/gu, '').toLowerCase()));
  for (const route of ['', 'work', 'info', ...cities, ...routes]) {
    const page = await html(route);
    assert.doesNotMatch(page, /\/archive\/|\/resource\/image\/|\.pdf"/i);
    const base = page.match(/<base href="([^"]+)"/)[1];
    assert.equal(normalize(join('dist', route, base)), 'dist/');
    for (const [,file] of page.matchAll(/(?:href|src|data-manifest)="([^"]+)"/g)) {
      if (/^(?:https?:|data:|mailto:|#|\.\.)/.test(file)) continue;
      assert.ok(!file.startsWith('/'), file);
      await exists(file);
    }
    for (const match of page.matchAll(/srcset="([^"]+)"/g)) {
      for (const size of match[1].split(', ')) {
        const [file, width] = size.split(' ');
        const info = await sharp(join('dist', file)).metadata();
        assert.equal(info.format, 'webp');
        assert.equal(info.width + 'w', width);
      }
    }
    const manifest = page.match(/data-manifest="([^"]+)"/)?.[1];
    if (!manifest) continue;
    const book = await json(manifest);
    await offline(manifest);
    // A different query string would make the browser download the cover twice.
    assert.equal(page.match(/data-first-page="([^"]+)"/)?.[1],
      join(dirname(manifest), book.pages[0]) + '?v=' + book.revision);
    const engine = page.match(/data-engine="([^"]+)"/)[1];
    assert.doesNotMatch(page, /(?:src|href)="(?:local\.js|assets\/reader-)/);
    await exists('local.js');
    for (const script of ['inline-book.css', 'paper-sound.js', 'inline-foldout.js', 'inline-book.js']) {
      await exists(engine + '/scripts/' + script);
    }
    await offline(engine + '/vendor/paper-flipbook/renderer.js');
    assert.equal(book.pages.length, book.pageCount);
    assert.ok(page.indexOf('data-manifest') > page.indexOf('class="photos"'));
    for (const file of book.pages) await offline(join(dirname(manifest), file));
    for (const meta of book.pageMeta) {
      if (meta.closed) await offline(join(dirname(manifest), meta.closed));
      for (const panel of meta.fold?.panels || []) await exists(join(dirname(manifest), panel.file));
    }
  }
});

test('the release publishes the new site without old pages, source documents or full fonts', async () => {
  const config = JSON.parse(await readFile('vercel.json', 'utf8'));
  assert.equal(config.outputDirectory, 'dist');
  assert.equal(config.buildCommand, 'npm run release');
  assert.notEqual(config.git?.deploymentEnabled, false);
  assert.notEqual(config.git?.deploymentEnabled?.main, false);
  const files = await readdir(config.outputDirectory, {recursive: true});
  for (const file of files) {
    assert.doesNotMatch(file, /^(?:archive|resource|src|node_modules)(?:[\\/]|$)|\.(?:pdf|psd|ai|otf|ttf)$/i);
  }
});
