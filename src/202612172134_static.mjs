import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import subsetFont from 'subset-font';

function face(family, weight, bytes, descriptors = '') {
  return `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:block;${descriptors}src:url("data:font/woff2;base64,${bytes.toString('base64')}") format("woff2")}`;
}

// Both WOFF2 files contain complementary subsets. Keep only glyphs used in the copy.
async function harmony(glyphs, style, weight) {
  const ranges = (await readFile('resource/fonts/202612171852_site-ranges.txt', 'utf8')).trim()
    .split(',').map(range => range.slice(2).split('-').map(hex => parseInt(hex, 16)));
  const groups = { site: [], fallback: [] };
  for (const char of new Set(glyphs)) {
    const code = char.codePointAt(0);
    if (code <= 255) continue;
    const known = ranges.some(([low, high = low]) => low <= code && code <= high);
    groups[known ? 'site' : 'fallback'].push(char);
  }
  const faces = [];
  for (const [part, chars] of Object.entries(groups)) {
    if (chars.length === 0) continue;
    const source = await readFile(`resource/fonts/HarmonyOS_Sans_SC_${style}.${part}.woff2`);
    const bytes = await subsetFont(source, chars.join(''), {targetFormat:'woff2'});
    const range = chars.map(char => 'U+' + char.codePointAt(0).toString(16)).join(',');
    faces.push(face('HarmonyOS Sans', weight, bytes, `unicode-range:${range};`));
  }
  return faces.join('\n');
}

export async function siteFonts(items, output, asset) {
  const dir = 'node_modules/@fontsource-variable/google-sans';
  await copyFile(join(dir, 'LICENSE'), join(output, 'google-sans-LICENSE.txt'));
  const google = await readFile(join(dir, 'files/google-sans-latin-full-normal.woff2'));
  // Gecko can miss the final opsz master even with an explicit "opsz" 18.
  // Keep the variable axis below 18px and bake its endpoint for larger type.
  async function latin(weight, text) {
    const axes = {wght:700, GRAD:weight === 900 ? 200 : 0};
    const options = {targetFormat:'woff2', keepAllGlyphs:text === undefined};
    return [
      face('Google Sans', weight, await subsetFont(google, text, {...options, variationAxes:axes})),
      face('Google Sans 18', weight, await subsetFont(google, text, {...options, variationAxes:{...axes, opsz:18}}))
    ].join('\n');
  }
  // The footer wordmark is the only place using RBA Regular, so ship just its three glyphs.
  // The subset keeps COLR/CPAL: R and B are red, while A takes the page's black text color.
  // Shape all three letters together: splitting the text breaks B/A kerning in WebKit.
  // Use the font's hhea baseline, since its OS/2 ascender differs by 0.2em.
  const shared = [
    await latin(700),
    face('RBA', 400, await readFile('resource/fonts/202612251223_RBA-Regular.woff2'),
      'ascent-override:100%;descent-override:20%;line-gap-override:0%;')
  ].join('\n');
  const text = items.map(item => item.name + item.copy).join('') +
    '画册加载中…重试重新加载画册拉开收起翻页上一页下一页加载失败书页暂时未能加载';
  const glyphs = [...new Set([...text].filter(c => c.codePointAt(0) > 255))].sort().join('');
  const chinese = await asset('harmonyos-sans-bold.css', await harmony(glyphs, 'Bold', 700));
  const strong = items.map(item => item.strong).join('');
  if (!strong) return { shared, chinese };
  const heavy = await asset('heavy.css', [
    await latin(900, strong),
    await harmony(strong, 'Black', 900)
  ].join('\n'));
  return { shared, chinese, heavy };
}

// File-only payloads are never requested when the site is served over HTTP.
// Keep each book page separate so turning one page never loads the whole book.
export async function localPayloads(root) {
  for (const file of await readdir(root, {recursive:true})) {
    let value;
    const source = join(root, file);
    if (file.endsWith('paper-flipbook/renderer.js')) {
      const renderer = await readFile(source, 'utf8');
      value = renderer.replace('export function createPaperRenderer', 'function createPaperRenderer') +
        '\ndocument.currentScript.payload = {createPaperRenderer};';
    } else if (file.endsWith('.json')) {
      value = assign(JSON.parse(await readFile(source, 'utf8')));
    } else if (/(-page\.webp|\.m4a)$/.test(file)) {
      value = assign((await readFile(source)).toString('base64'));
    }
    if (value) await writeFile(source + '.local.js', value);
  }
}

function assign(value) {
  return 'document.currentScript.payload=' + JSON.stringify(value) + ';\n';
}
