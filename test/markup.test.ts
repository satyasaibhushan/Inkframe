import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
const url = process.env.TEST_DATABASE_URL;

test('workspace isolation, immutable images and competing saves', { skip: !url }, async (t) => {
  assert.ok(url);
  process.env.DATABASE_URL = url;
  const { pool, initDatabase } = await import('../server/database.ts');
  const { createApp } = await import('../server/app.ts');
  await initDatabase(url);
  const origin = 'http://localhost';
  const app = createApp(origin).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const address = app.address();
  assert.ok(address && typeof address !== 'string');
  const workspace = randomUUID();
  t.after(async () => {
    app.close();
    await pool.query('DELETE FROM markup.revisions WHERE workspace=$1', [workspace]);
    await pool.query('DELETE FROM markup.images WHERE workspace=$1', [workspace]);
    await pool.end();
  });
  const call = (path = '', body?: string, owner = workspace, type = 'application/json') =>
    fetch(origin.replace('localhost', '127.0.0.1:' + address.port) + '/api/trupeer' + path, {
      method: body ? 'POST' : 'GET',
      headers: { origin, cookie: 'markup=' + owner, 'content-type': type },
      body,
    });
  const doc = JSON.stringify({
    id: 'sso',
    markdown: '# First',
    edits: {},
    version: 0,
  });
  const results = await Promise.all([call('', doc), call('', doc)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual(await (await call('', undefined, randomUUID())).json(), []);
  assert.equal((await (await call('/history/sso')).json())[0].markdown, '# First');
  const remove = (owner: string, version: number) =>
    fetch('http://127.0.0.1:' + address.port + '/api/trupeer/sso/' + version, {
      method: 'DELETE',
      headers: { origin, cookie: 'markup=' + owner },
    });
  assert.equal((await remove(randomUUID(), 1)).status, 409);
  assert.equal((await remove(workspace, 2)).status, 409);
  assert.equal((await remove(workspace, 1)).status, 204);
  assert.deepEqual(await (await call('/history/sso')).json(), []);
  const { src } = await (await call('/images', 'bytes', workspace, 'image/png')).json();
  const path = src.slice('/api/trupeer'.length);
  assert.equal(await (await call(path)).text(), 'bytes');
  assert.equal((await call(path, undefined, randomUUID())).status, 404);
});
