import { cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const mono = dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json'));
await mkdir('public/markup-font', { recursive: true });
await cp(join(mono, 'ttf/DejaVuSansMono.ttf'), 'public/markup-font/mono.ttf');
await cp(join(mono, 'LICENSE'), 'public/markup-font/LICENSE');

const { readdir, readFile, writeFile } = await import('node:fs/promises');
const { zipSync } = await import('fflate');
const samples = {};
for (const name of (await readdir('public/trupeer', { recursive: true })).sort()) {
  if (/\.(md|png|jpg)$/.test(name)) samples[name] = await readFile(join('public/trupeer', name));
}
await writeFile('public/inkframe-samples.zip', zipSync(samples, { level: 0 }));
