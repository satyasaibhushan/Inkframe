import type { Revision } from '../../shared/markup';
export const title = (d: Revision) =>
  d.markdown
    .split('\n')[0]
    ?.replace(/^#+\s*/, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .slice(0, 90) || 'Untitled document';
export async function api<T>(path: string, body?: Blob | string): Promise<T> {
  const response = await fetch('/api/trupeer' + path, {
    method: body ? 'POST' : 'GET',
    headers: typeof body === 'string' ? { 'Content-Type': 'application/json' } : undefined,
    body,
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? 'Save failed');
  return data;
}
export async function openWorkspace() {
  let owner = document.cookie.match(/(?:^|; *)markup=([a-f0-9-]+)/)?.[1];
  if (!owner) {
    owner = crypto.randomUUID();
    document.cookie = 'markup=' + owner + '; Max-Age=31536000; SameSite=Strict; Path=/';
  }
  const prefix = 'markup:' + owner + ':';
  const saved = await api<Revision[]>('');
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
  return { prefix, docs, pending };
}
