import http from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { createReadStream, watch } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve, extname, sep, join } from 'node:path';

const root = resolve(import.meta.dirname, '../dist');
if (process.argv.includes('--watch')) {
  let timer, building = false, pending = false;
  function rebuild() {
    if (building) { pending = true; return; }
    building = true;
    const child = spawn(process.execPath, [join(import.meta.dirname, '202612192303_build.mjs')], {stdio:'inherit'});
    child.on('exit', code => {
      building = false;
      console.log(code ? '构建失败，预览保留上次成功的内容。' : '内容已更新，请刷新浏览器。');
      if (pending) { pending = false; rebuild(); }
    });
  }
  for (const name of ['resource/image', 'resource/social', 'src']) {
    watch(join(root, '..', name), {recursive: true}, (_, file) => {
      if (file?.split(sep).some(part => part.startsWith('.'))) return;
      clearTimeout(timer);
      timer = setTimeout(rebuild, 400);
    });
  }
}
const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.json':'application/json', '.txt':'text/plain; charset=utf-8', '.webp':'image/webp', '.png':'image/png',
  '.mp4':'video/mp4', '.webm':'video/webm', '.m4a':'audio/mp4', '.woff2':'font/woff2',
  '.glb':'model/gltf-binary', '.wasm':'application/wasm'
};
const server = http.createServer(async (req, res) => {
  const finish = (code, headers) => res.writeHead(code, headers).end();
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    // Mirror the public URLs when previewing old bookmarks locally.
    const clean = path.replace(/\/index\.html$|\/$/, '').replace(/^\/work\/Brand Party$/, '/work/brandparty') || '/';
    if (clean !== path && /^\/(?:work(?:\/[^/]+)?|info|changsha|zhuzhou)?$/.test(clean)) {
      return finish(308, { Location: encodeURI(clean) + url.search });
    }
    let file = resolve(root, '.' + path);
    if (file !== root && !file.startsWith(root + sep)) return finish(403);
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const { size } = await stat(file);
    const headers = {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Accept-Ranges': 'bytes'
    };
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), size-1) : size-1;
    if (range && start > end) return finish(416, {'Content-Range': `bytes */${size}`});
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    headers['Content-Length'] = end-start+1;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD' || !size) return res.end();
    createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  } catch (error) {
    finish(['ENOENT','ENOTDIR'].includes(error.code) ? 404 : 400);
  }
});
server.listen(Number(process.env.PORT || 8080), '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/`;
  console.log(`Preview ${url}`);
  if (process.argv.includes('--open')) execFile('/usr/bin/open', ['-a', 'Google Chrome', url], error => {
    if (error) console.error(`请手动打开 ${url}`);
  });
});
