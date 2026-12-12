import { openDB, type DBSchema } from 'idb';
import type { Revision } from '../../shared/markup';

export type Version = Revision & { created: string };
interface GuestDatabase extends DBSchema {
  documents: { key: string; value: Version[] };
  images: { key: string; value: Blob };
}

function connect() {
  return openDB<GuestDatabase>('inkframe-guest', 1, {
    upgrade(db) {
      db.createObjectStore('documents');
      db.createObjectStore('images');
    },
  });
}
let connection: ReturnType<typeof connect> | undefined;
const database = () => (connection ??= connect());
export const guestPrefix = '/inkframe-local/';
export async function guestImage(src: string) {
  const image = await (await database()).get('images', src);
  if (!image) throw Error('Image unavailable on this device.');
  return image;
}
export const guestStore = {
  async list() {
    return (await (await database()).getAll('documents')).map((versions) => versions[0]!);
  },
  async history(id: string) {
    return (await (await database()).get('documents', id)) ?? [];
  },
  async image(file: Blob) {
    const src = guestPrefix + crypto.randomUUID();
    await (await database()).put('images', file, src);
    return src;
  },
  async save(doc: Revision) {
    const tx = (await database()).transaction('documents', 'readwrite');
    const versions = (await tx.store.get(doc.id)) ?? [];
    if ((versions[0]?.version ?? 0) !== doc.version)
      throw Error('A newer version exists. Save your draft as a copy.');
    const version = doc.version + 1;
    await tx.store.put(
      [{ ...doc, version, created: new Date().toISOString() }, ...versions.slice(0, 29)],
      doc.id,
    );
    await tx.done;
    return { version };
  },
  async remove(doc: Revision) {
    const tx = (await database()).transaction(['documents', 'images'], 'readwrite');
    const documents = tx.objectStore('documents');
    const versions = await documents.get(doc.id);
    if (versions?.[0]?.version !== doc.version) throw Error('Document changed. Reload before deleting.');
    await documents.delete(doc.id);
    // Duplicates and old revisions can still need the same original.
    const remaining = (await documents.getAll()).flat();
    const sources = versions.flatMap((v) => v.markdown.match(/\/inkframe-local\/[a-f0-9-]+/g) ?? []);
    for (const src of new Set(sources))
      if (!remaining.some((v) => v.markdown.includes(src))) await tx.objectStore('images').delete(src);
    await tx.done;
  },
};
