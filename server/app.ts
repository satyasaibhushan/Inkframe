import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { markupRouter } from './markup.ts';
import { pool } from './database.ts';
import { HttpError, inputError } from './http.ts';

export function createApp(origin = process.env.APP_ORIGIN ?? 'http://127.0.0.1:3770') {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ strictTransportSecurity: false }));
  app.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!['GET', 'HEAD'].includes(req.method) && req.get('origin') !== origin)
      throw new HttpError(403, 'Request origin is not allowed.');
    next();
  });
  app.get('/api/health', async (_, res) => {
    await pool.query('SELECT 1 FROM markup.revisions LIMIT 0');
    res.json({ status: 'ok' });
  });
  app.use('/api/trupeer', markupRouter());
  const errors: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    if (error instanceof HttpError) res.status(error.status).json({ error: error.message });
    else if (error instanceof SyntaxError || error instanceof ZodError)
      res.status(400).json({ error: inputError });
    else if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large')
      res.status(413).json({ error: 'File too large.' });
    else res.status(500).json({ error: 'Unable to complete this request.' });
  };
  app.use(errors);
  return app;
}
