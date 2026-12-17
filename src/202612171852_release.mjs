import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

// On Vercel only the HTTP assets are served. Local previews retain the file: copies.
if (process.env.VERCEL === '1') {
  for (const file of await readdir('dist/assets', { recursive: true })) {
    if (file.endsWith('.local.js')) await rm(join('dist/assets', file));
  }
}
