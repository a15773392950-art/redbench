import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import sharp from 'sharp';
import subsetFont from 'subset-font';

const text = file => readFile(join('dist', file), 'utf8');
const json = async file => JSON.parse(await text(file));
const html = route => text(join(route, 'index.html'));
const exists = file => access(join('dist', file));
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
  for (const name of ['Google Sans', 'HarmonyOS Sans']) {
    const bold = faces.find(face => face.includes(`"${name}"`) && /font-weight:\s*700\b/.test(face));
    assert.ok(bold?.includes('data:font/woff2;base64,'), `Missing local ${name} Bold`);
  }
});

test('home is text-only, navigation and footer are shared', async () => {
  for (const [route, nav] of [['', 'home'], ['work', 'work'], ['info', 'info']]) {
    const page = await html(route);
    assert.equal(page.match(/aria-current="page"/g)?.length, 1);
    assert.ok(page.includes(`data-nav="${nav}" aria-current="page"`));
    assert.ok(page.includes('<div class="signature" role="img" aria-label="RBA"></div>'));
    assert.doesNotMatch(page, /class="archive"|四次进入旧版|portfolio\.redbench\.art/);
    const places = page.match(/<div class="places">(.*?)<\/div>/)?.[1];
    assert.equal(places?.replace(/<\/?span>/g, ''), 'Changsha, Hunan, China<br>Zhuzhou, Hunan, China');
    if (!route) {
      assert.match(page, /<main><\/main>/);
      assert.doesNotMatch(page, /<img|\/archive\/|\.webp|reader-/);
    }
  }
});

test('the Didot wordmark is embedded for offline display', async () => {
  const css = await text((await html('')).match(/href="([^"]+-site.css)"/)[1]);
  const encoded = css.match(/url\("data:image\/svg\+xml;base64,([^"]+)"\)/)?.[1];
  assert.ok(encoded);
  assert.deepEqual(Buffer.from(encoded, 'base64'), await readFile('src/202612171313_RBA-Didot.svg'));
});

test('published Google Sans faces retain kerning and optical sizing', async () => {
  const files = (await readdir('dist/assets')).filter(file => /-(site|heavy)\.css$/.test(file));
  for (const file of files) {
    const css = await text('assets/' + file);
    if (file.endsWith('-site.css')) {
      assert.ok(css.includes('font-kerning: normal'));
      assert.ok(css.includes('font-optical-sizing: auto'));
    }
    const data = css.match(/font-family:"Google Sans";[^}]*base64,([^"]+)/)?.[1];
    assert.ok(data, file);
    const font = await subsetFont(Buffer.from(data, 'base64'), undefined, {
      targetFormat: 'sfnt', keepAllGlyphs: true
    });
    for (const tag of ['GPOS', 'kern', 'opsz']) assert.ok(font.includes(tag), file + ' missing ' + tag);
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

test('WORK has three desktop columns and two on phones, with matching image sizes', async () => {
  const grid = await html('work');
  const css = await text(grid.match(/href="([^"]+-site.css)"/)[1]);
  const columns = [...css.matchAll(/\.grid\s*\{[^}]*grid-template-columns:\s*repeat\((\d+)/g)];
  assert.deepEqual(columns.map(match => match[1]), ['3', '2']);
  const main = grid.match(/<main>([\s\S]*)<\/main>/)[1];
  for (const [, sizes] of main.matchAll(/<img [^>]*sizes="([^"]+)"/g)) {
    assert.equal(sizes, '(max-width: 600px) 44.37vw, 28.32vw');
  }
});

test('only pages with strong text load distinct 900 faces for both scripts', async () => {
  const routes = [...(await html('work')).matchAll(/class="tile" href="([^"]+)\/index\.html"/g)];
  for (const route of ['', 'work', 'info', ...routes.map(m => m[1])]) {
    const page = await html(route);
    const heavy = page.match(/href="([^"]+-heavy.css)"/)?.[1];
    assert.equal(Boolean(heavy), page.includes('<strong>'), route);
    if (!heavy) continue;
    const css = await text(page.match(/href="([^"]+-site.css)"/)[1]);
    assert.ok(/\.copy strong\s*\{\s*font-weight:\s*900/.test(css));
    const faces = await text(heavy);
    for (const family of ['Google Sans', 'HarmonyOS Sans']) {
      const rule = faces.split('\n').find(face => face.includes(`font-family:"${family}"`));
      if (family === "HarmonyOS Sans" && !/<strong>[^<]*[\u3400-\u9fff]/u.test(page)) continue;
      assert.ok(rule?.includes('font-weight:900') && rule.includes('base64,d09GMg'), family);
    }
  }
});

test('works.json matches the published gallery, including ordered video and INFO assets', async () => {
  const { works, info } = await json('works.json');
  const grid = await html('work');
  assert.deepEqual(works.map(w => w.href), [...grid.matchAll(/class="tile" href="([^"]+)"/g)].map(m => m[1]));
  assert.equal(info.href, 'info/index.html');
  for (const item of [...works, info]) {
    const page = await text(item.href);
    const folder = join('resource/image', item === info ? 'info' : item.id + ' ' + item.name);
    const files = await readdir(folder);
    if (files.includes('content.md')) assert.equal(item.content, await readFile(join(folder, 'content.md'), 'utf8'));
    if (files.includes('sort.md') && item !== info) assert.equal(item.sort, (await readFile(join(folder, 'sort.md'), 'utf8')).trim());
    if (item !== info) {
      assert.ok(grid.includes(`src="${item.cover}"`));
      if (item.title) assert.ok(grid.includes(`src="${item.title}"`));
    }
    const gallery = page.match(/<div class="photos">([\s\S]*?)<\/div>/)?.[1] || '';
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
  const routes = Array.from(grid.matchAll(/class="tile" href="([^"]+)\/index\.html"/g), m => m[1]);
  const folders = (await readdir('resource/image')).filter(name => /^\d+\s/.test(name))
    .sort((a,b) => parseInt(a) - parseInt(b));
  assert.deepEqual(routes, folders.map(name => 'work/' + name.replace(/^\d+\s+/, '')));
  for (const route of ['', 'work', 'info', ...routes]) {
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
    const engine = page.match(/data-engine="([^"]+)"/)[1];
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
