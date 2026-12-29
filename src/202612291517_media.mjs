import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, extname } from 'node:path';
import sharp from 'sharp';

export const hash = data => createHash('sha256').update(data).digest('hex').slice(0, 16);
const compare = new Intl.Collator('zh-CN', { numeric: true }).compare;
const images = /\.(webp|png|jpe?g|avif|gif)$/i;
const videos = /\.(mp4|mov|m4v|webm)$/i;
const run = promisify(execFile);

export async function list(dir, folders = false) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return entries
    .filter(entry => !entry.name.startsWith('.') && (folders ? entry.isDirectory() : entry.isFile()))
    .map(entry => entry.name).sort(compare);
}

function pictureFiles(files) {
  const webp = new Set(files.filter(f => /\.webp$/i.test(f)).map(f => f.slice(0, -5)));
  return files.filter(f => images.test(f) && (/\.webp$/i.test(f) || !webp.has(f.slice(0, -extname(f).length))));
}

export function media(output) {
  const assets = join(output, 'assets');

  async function asset(name, bytes) {
    const file = `${hash(bytes)}-${name}`;
    await writeFile(join(assets, file), bytes);
    return 'assets/' + file;
  }

  // Reuse a previous build only if the input, encoder and all options match.
  // No persistent cache of deleted projects or uncompressed intermediates.
  async function webp(input, role, width, quality, background) {
    const options = quality === 'lossless' ? { lossless: true, effort: 4 }
      : { quality, effort: 4, smartSubsample: true };
    const key = hash(JSON.stringify([hash(input) + (background || ''), width, options, sharp.versions]));
    const file = `${key}-${role}.webp`;
    const dest = join(assets, file);
    try {
      await copyFile(join('dist/assets', file), dest);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const image = sharp(input, { animated: true }).autoOrient().resize({width, withoutEnlargement: true});
      if (background) image.flatten({background});
      await image.webp(options).toFile(dest);
    }
    return 'assets/' + file;
  }

  async function picture(file, role, matte) {
    const input = await readFile(file);
    const info = await sharp(input, { animated: true }).metadata();
    const width = info.autoOrient?.width ?? info.width;
    const height = info.pageHeight ?? info.autoOrient?.height ?? info.height;
    const isPhoto = role === 'photo';
    const sizes = isPhoto ? [720, 1200, 2000] : [384, 768, 1152];
    const widths = [...new Set(sizes.map(size => Math.min(size, width)))];
    const variants = [];
    const background = info.hasAlpha ? matte : undefined;
    for (const target of widths) {
      const original = target === width && info.format === 'webp' && !info.orientation;
      const url = original && !background ? await asset(role + '.webp', input)
        : await webp(input, role, target, original ? 'lossless' : isPhoto ? 86 : 89, background);
      variants.push({ width: target, url });
    }
    return { width, height, url: variants.at(-1).url,
      srcset: variants.map(v => `${v.url} ${v.width}w`).join(', ') };
  }

  async function video(file) {
    // Web-ready MP4 files are already encoded for playback.
    if (/\.web\.mp4$/i.test(file)) {
      const bytes = await readFile(file);
      const video = { type: 'video', url: await asset('video.mp4', bytes) };
      // Key the still by its source video so replacing a movie never reuses a stale poster.
      const dir = join(dirname(file), 'posters');
      const suffix = '_' + hash(bytes) + '.webp';
      const name = (await list(dir)).findLast(file => file.endsWith(suffix));
      if (name) {
        const still = await readFile(join(dir, name));
        const { width, height } = await sharp(still).metadata();
        video.poster = await asset('poster.webp', still);
        Object.assign(video, { width, height });
      }
      return video;
    }
    const options = ['-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1',
      '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,setsar=1",
      '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart'];
    const key = hash(JSON.stringify([hash(await readFile(file)), options]));
    const url = `assets/${key}-video.mp4`;
    const target = join(output, url);
    try {
      await copyFile(join('dist', url), target);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      try {
        await run(process.env.FFMPEG_PATH || 'ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', '-i', file, ...options, target]);
      } catch (err) {
        if (err.code !== 'ENOENT' || process.platform !== 'darwin') throw err;
        await run('/usr/bin/avconvert', ['--source', file, '--output', target, '--preset', 'Preset1920x1080']);
      }
    }
    return { type: 'video', url };
  }

  async function book(folder) {
    const dir = join(folder, 'book');
    const files = await list(dir);
    const stored = files.includes('book.json');
    const pages = pictureFiles(await list(join(dir, 'pages'))).map(file => 'pages/' + file);
    const config = stored ? JSON.parse(await readFile(join(dir, 'book.json'), 'utf8')) :
      { pages: pages.length ? pages : pictureFiles(files) };
    if (!stored && !config.pages.length) {
      if (files.some(f => /\.pdf$/i.test(f))) throw new Error(`${dir} 需要先导出书页图片`);
      return null;
    }
    if (!config.pages?.length || (stored && (config.pageCount !== config.pages.length || !(config.width > 0 && config.height > 0)))) {
      throw new Error(`请核对 ${dir}/book.json 的页数和尺寸`);
    }
    if (!stored) {
      const {width, height} = await sharp(join(dir, config.pages[0])).metadata();
      Object.assign(config, { width, height, pageCount: config.pages.length });
    }
    // Keep only reader assets, including smaller inserts and foldout panels.
    const seen = new Map();
    async function pageUrl(name) {
      if (!/^(?:pages\/)?[^/\\]+$/i.test(name) || !images.test(name)) throw new Error(`无效书页 ${dir}/${name}`);
      if (!seen.has(name)) {
        const bytes = await readFile(join(dir, name));
        const info = await sharp(bytes).metadata();
        // A desktop page is 500 CSS pixels, a phone page about 360.
        const url = info.format === 'webp' && info.width <= 1080
          ? await asset('page.webp', bytes) : await webp(bytes, 'page', 1080, 87);
        seen.set(name, url.slice('assets/'.length));
      }
      return seen.get(name);
    }
    const manifest = { width: config.width, height: config.height, pageCount: config.pageCount,
      pages: [], pageMeta: config.pageMeta || [] };
    for (const [i, name] of config.pages.entries()) {
      const meta = manifest.pageMeta[i];
      manifest.pages.push(await pageUrl(meta?.closed || name));
      if (meta?.closed) meta.closed = manifest.pages[i];
      for (const panel of meta?.fold?.panels || []) panel.file = await pageUrl(panel.file);
    }
    manifest.revision = hash(JSON.stringify(manifest));
    return {
      url: await asset('book.json', JSON.stringify(manifest)),
      firstPage: 'assets/' + manifest.pages[0] + '?v=' + manifest.revision,
      ratio: config.height / config.width
    };
  }

  async function project(folder, {standalone = false, photoBackground, contentFiles = []} = {}) {
    const files = await list(folder);
    const pictures = pictureFiles(files);
    function find(role) {
      const exact = pictures.find(f => f.toLowerCase().startsWith(role + '.'));
      if (exact) return exact;
      const numbered = pictures.filter(f => new RegExp('^' + role + '[0-9]+[.]', 'i').test(f));
      if (numbered.length > 1) throw new Error(`${folder} 有多个 ${role} 候选，请指定文件名`);
      return numbered[0];
    }
    const content = [...contentFiles, 'content.md', 'content.txt', 'content'].find(f => files.includes(f));
    const result = {
      markdown: content ? await readFile(join(folder, content), 'utf8') : '',
      photos: [], book: await book(folder)
    };
    if (!standalone) {
      const cover = find('cover'), title = find('title');
      if (!cover) throw new Error(`${folder} 缺少 cover 图片`);
      result.cover = await picture(join(folder, cover), 'cover');
      if (title) result.title = await picture(join(folder, title), 'title');
      const sort = ['sort.md', 'sort.txt'].find(f => files.includes(f));
      result.sort = sort ? (await readFile(join(folder, sort), 'utf8')).trim() : '';
    }
    const contents = await list(join(folder, 'photo'));
    const photos = [...pictureFiles(contents), ...contents.filter(file => videos.test(file))]
      .sort(compare).map(file => join('photo', file));
    if (standalone) photos.unshift(...pictures);
    for (const file of photos) {
      const src = join(folder, file);
      const photo = videos.test(file) ? await video(src) : await picture(src, 'photo', photoBackground);
      result.photos.push({ ...photo, filename: basename(file) });
    }
    return result;
  }

  return { asset, project };
}
