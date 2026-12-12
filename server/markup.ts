import express from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { accountGuard, authRouter } from './auth.ts';
import { revision } from '../shared/markup.ts';
import { pool, transaction } from './database.ts';
import { HttpError } from './http.ts';

export function markupRouter() {
  const router = express.Router();
  const documents = express.Router();
  const session = 'inkframe_session';
  router.use('/auth', express.json({ limit: '16kb' }), authRouter(session));
  router.use(
    '/account/:owner',
    accountGuard(session),
    (req, res, next) => {
      const { id } = res.locals.account;
      if (req.params.owner !== id) throw new HttpError(403, 'Account changed. Reload to continue.');
      // Legacy browser keys are UUIDv4. Reserve a disjoint UUID namespace for accounts.
      res.locals.workspace = id.slice(0, 14) + '8' + id.slice(15);
      next();
    },
    documents,
  );
  router.use((req, res, next) => {
    const token = req.headers.cookie?.match(/(?:^|; *)markup=([a-f0-9-]+)(?:;|$)/)?.[1];
    if (!z.uuidv4().safeParse(token).success)
      throw new HttpError(401, 'Enable cookies to save documents.');
    res.locals.workspace = token;
    next();
  }, documents);
  documents.get('/', async (_, res) => {
    const result = await pool.query(
      `SELECT DISTINCT ON (id) id, version, markdown, edits
      FROM markup.revisions WHERE workspace=$1 ORDER BY id, version DESC`,
      [res.locals.workspace],
    );
    res.json(result.rows);
  });
  documents.get('/history/:id', async (req, res) => {
    const result = await pool.query(
      `SELECT id, version, markdown, edits, created FROM markup.revisions
      WHERE workspace=$1 AND id=$2 ORDER BY version DESC LIMIT 30`,
      [res.locals.workspace, req.params.id],
    );
    res.json(result.rows);
  });
  documents.delete('/:id/:version', async (req, res) => {
    const id = revision.shape.id.parse(req.params.id);
    const version = z.coerce.number().int().positive().parse(req.params.version);
    const owner = res.locals.workspace;
    await transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [owner]);
      const removed = await db.query(
        `DELETE FROM markup.revisions WHERE workspace=$1 AND id=$2 AND
          (SELECT max(version) FROM markup.revisions WHERE workspace=$1 AND id=$2)=$3`,
        [owner, id, version],
      );
      if (!removed.rowCount) throw new HttpError(409, 'Document changed. Reload before deleting.');
    });
    res.sendStatus(204);
  });
  documents.post('/', express.json({ limit: '1mb' }), async (req, res) => {
    const { id, markdown, edits, version } = revision.parse(req.body);
    const owner = res.locals.workspace;
    await transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [owner]);
      const latest = await db.query(
        'SELECT max(version) AS version FROM markup.revisions WHERE workspace=$1 AND id=$2',
        [owner, id],
      );
      if ((latest.rows[0].version ?? 0) !== version)
        throw new HttpError(409, 'A newer version exists. Save your draft as a copy.');
      await db.query(
        'INSERT INTO markup.revisions(workspace,id,version,markdown,edits) VALUES ($1,$2,$3,$4,$5)',
        [owner, id, version + 1, markdown, edits],
      );
      await db.query('DELETE FROM markup.revisions WHERE workspace=$1 AND id=$2 AND version <= $3', [
        owner,
        id,
        version - 29,
      ]);
    });
    res.json({ version: version + 1 });
  });
  documents.post(
    '/images',
    express.raw({
      type: ['image/png', 'image/jpeg', 'image/webp'],
      limit: '4mb',
    }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || !req.body.length)
        throw new HttpError(400, 'Choose a PNG, JPEG or WebP image.');
      const id = randomUUID();
      await pool.query('INSERT INTO markup.images(workspace,id,mime,bytes) VALUES ($1,$2,$3,$4)', [
        res.locals.workspace,
        id,
        req.get('content-type'),
        req.body,
      ]);
      res.json({ src: req.baseUrl + '/images/' + id });
    },
  );
  documents.get('/images/:id', async (req, res) => {
    const result = await pool.query(
      'SELECT mime,bytes FROM markup.images WHERE workspace=$1 AND id=$2',
      [res.locals.workspace, z.uuid().parse(req.params.id)],
    );
    if (!result.rowCount) throw new HttpError(404, 'Image unavailable.');
    res.type(result.rows[0].mime).send(result.rows[0].bytes);
  });
  return router;
}
