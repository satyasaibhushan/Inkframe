import { guestStore, type Version } from './guest';
import type { Account } from '../../shared/contracts';
import type { Revision } from '../../shared/markup';
export const title = (d: Revision) =>
  d.markdown
    .split('\n')[0]
    ?.replace(/^#+\s*/, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .slice(0, 90) || 'Untitled document';
async function api<T>(path: string, body?: Blob | string): Promise<T> {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: typeof body === 'string' ? { 'Content-Type': 'application/json' } : undefined,
    body,
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? 'Save failed');
  return data;
}
export type SaveImage = (file: Blob) => Promise<string>;
function remote(base: string) {
  return {
    list: () => api<Revision[]>(base),
    history: (id: string) => api<Version[]>(base + '/history/' + id),
    image: async (file: Blob) => (await api<{ src: string }>(base + '/images', file)).src,
    save: (doc: Revision) => api<{ version: number }>(base, JSON.stringify(doc)),
    async remove(doc: Revision) {
      const response = await fetch(base + '/' + doc.id + '/' + doc.version, { method: 'DELETE' });
      if (!response.ok) throw Error('Could not delete. Reload before trying again.');
    },
  };
}
export type Identity = 'guest' | 'legacy' | Account;
export const legacyKey = () => document.cookie.match(/(?:^|; *)markup=([a-f0-9-]{36})(?:;|$)/)?.[1];
export async function openWorkspace(identity: Identity) {
  const owner =
    identity === 'legacy' ? legacyKey() : identity === 'guest' ? 'guest' : 'account:' + identity.id;
  if (!owner) throw Error('Previous browser session unavailable.');
  const prefix = 'markup:' + owner + ':';
  const store =
    identity === 'guest'
      ? guestStore
      : remote('/api/trupeer' + (identity === 'legacy' ? '' : '/account/' + identity.id));
  const saved: Revision[] = await store.list();
  const docs = new Map(saved.map((d) => [d.id, d]));
  const pending: Revision[] = [];
  for (const key of Object.keys(localStorage).filter(
    (k) => k.startsWith(prefix) && k !== prefix + 'active-id',
  )) {
    const doc: Revision = JSON.parse(localStorage.getItem(key)!);
    const stored = docs.get(doc.id);
    if (
      stored &&
      stored.version > doc.version &&
      stored.markdown === doc.markdown &&
      JSON.stringify(stored.edits) === JSON.stringify(doc.edits)
    ) {
      localStorage.removeItem(key);
      continue;
    }
    docs.set(doc.id, doc);
    pending.push(doc);
  }
  return { prefix, docs, pending, store, identity };
}
