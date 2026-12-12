import type { Revision } from '../../shared/markup';
import type { SaveImage } from './storage';

const accepted = /\.(md|markdown|png|jpe?g|webp)$/i;
const megabyte = 1024 * 1024;
const reference = /!\[([^\]\n]*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\s*\)/g;
function resolve(base: string, path: string) {
  const parts = base.split('/').slice(0, -1);
  for (const segment of decodeURIComponent(path).split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!parts.pop()) throw Error('Image is outside the imported folder.');
    } else parts.push(segment);
  }
  return parts.join('/');
}
async function collect(files: File[]) {
  const input = new Map<string, Blob>();
  let size = 0;
  const accept = (name: string, bytes: number) => {
    if (
      !accepted.test(name) ||
      name.includes('__MACOSX/') ||
      name.split('/').some((part) => part.startsWith('.'))
    )
      return false;
    size += bytes;
    if (size > 48 * megabyte || bytes > 4 * megabyte)
      throw Error('Choose up to 48 MB total, with each image under 4 MB.');
    return true;
  };
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    if (/\.zip$/i.test(path)) {
      if (file.size > 50 * megabyte) throw Error('ZIP files must be under 50 MB.');
      const { unzipSync } = await import('fflate');
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: (f) => accept(f.name, f.originalSize),
      });
      for (const [name, data] of Object.entries(entries))
        input.set(name, new Blob([new Uint8Array(data)]));
    } else if (accept(path, file.size)) input.set(path, file);
  }
  return input;
}
export async function importFiles(
  files: File[],
  progress: (text: string) => void,
  saveImage: SaveImage,
) {
  const input = await collect(files);
  const assets = new Map<string, Blob>();
  const docs: Revision[] = [];
  for (const [name, file] of input) {
    if (!/\.m(?:d|arkdown)$/i.test(name)) continue;
    const markdown = await file.text();
    if (markdown.length > 500000) throw Error('Markdown files must be under 500,000 characters.');
    for (const match of markdown.matchAll(reference)) {
      const path = resolve(name, match[2] ?? match[3]!);
      const asset = input.get(path);
      if (!asset || !/\.(png|jpe?g|webp)$/i.test(path))
        throw Error('Missing image “' + path + '”. Import the folder or ZIP with its images.');
      assets.set(path, asset);
    }
    docs.push({ id: crypto.randomUUID(), version: 0, markdown, edits: {} });
  }
  if (!docs.length) throw Error('Choose a Markdown file or a folder or ZIP containing one.');
  const uploaded = new Map<string, string>();
  for (const [name, asset] of assets) {
    progress('Importing image ' + (uploaded.size + 1) + ' of ' + assets.size);
    const type = /\.png$/i.test(name)
      ? 'image/png'
      : /\.webp$/i.test(name)
        ? 'image/webp'
        : 'image/jpeg';
    const bitmap = await createImageBitmap(asset);
    bitmap.close();
    const src = await saveImage(asset.slice(0, asset.size, type));
    uploaded.set(name, src);
  }
  const names = [...input.keys()].filter((name) => /\.m(?:d|arkdown)$/i.test(name));
  return docs.map((doc, i) => ({
    ...doc,
    markdown: doc.markdown.replace(
      reference,
      (_, alt: string, angle: string, plain: string) =>
        '![' + alt + '](' + uploaded.get(resolve(names[i]!, angle ?? plain)) + ')',
    ),
  }));
}
