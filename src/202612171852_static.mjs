import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import subsetFont from 'subset-font';

function face(family, weight, bytes) {
  return `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url("data:font/woff2;base64,${bytes.toString('base64')}") format("woff2")}`;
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
    faces.push(face('HarmonyOS Sans', weight, bytes).slice(0,-1) + ';unicode-range:' + range + '}');
  }
  return faces.join('\n');
}

export async function siteFonts(items, output, asset) {
  const dir = 'node_modules/@fontsource-variable/google-sans';
  await copyFile(join(dir, 'LICENSE'), join(output, 'google-sans-LICENSE.txt'));
  // Only pin weight and grade. Keep the designer's opsz axis and GPOS kerning in both faces.
  const google = await readFile(join(dir, 'files/google-sans-latin-full-normal.woff2'));
  // Google Sans ends at 700. Increase GRAD for stronger strokes at the same advance width.
  const latin = face('Google Sans', 700, await subsetFont(google, undefined, {
    targetFormat:'woff2', keepAllGlyphs:true, variationAxes:{wght:700, GRAD:0}
  }));
  const text = items.map(item => item.name + item.markdown).join('') +
    '画册加载中重试重新加载画册拉开收起翻页上一页下一页加载失败';
  const glyphs = [...new Set([...text].filter(c => c.codePointAt(0) > 255))].sort().join('');
  const chinese = await asset('harmonyos-sans-bold.css', await harmony(glyphs, 'Bold', 700));
  const strong = items.map(item => item.strong).join('');
  if (!strong) return { latin, chinese };
  const heavy = await asset('heavy.css', [
    face('Google Sans', 900, await subsetFont(google, strong, {
      targetFormat:'woff2', variationAxes:{wght:700, GRAD:200}
    })),
    await harmony(strong, 'Black', 900)
  ].join('\n'));
  return { latin, chinese, heavy };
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
