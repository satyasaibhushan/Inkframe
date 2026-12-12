import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Account } from '../shared/contracts.ts';
import { pool, transaction } from './database.ts';
import { HttpError } from './http.ts';

const scrypt = promisify(scryptCallback);
const defaultCookie = 'projects_session';
const lifetime = 7 * 24 * 60 * 60 * 1000;
const credentials = z.object({
  email: z.email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(10).max(128),
});
const cookieOptions = {
  httpOnly: true,
  secure: process.env.APP_ORIGIN?.startsWith('https://') ?? false,
  sameSite: 'lax' as const,
  path: '/',
};

async function passwordHash(password: string, salt: string) {
  return (await scrypt(password, salt, 64)) as Buffer;
}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function sessionToken(req: Request, cookieName: string) {
  const value = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}

async function createSession(account: Account, res: Response, cookieName: string) {
  const token = randomBytes(32).toString('hex');
  await transaction(async (db) => {
    await db.query('DELETE FROM platform.sessions WHERE expires_at <= now()');
    await db.query('INSERT INTO platform.sessions VALUES ($1, $2, $3)',
      [tokenHash(token), account.id, new Date(Date.now() + lifetime)]);
  });
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: lifetime }).json({ account });
}

export function accountGuard(cookieName: string): RequestHandler {
  return async (req, res, next) => {
    const token = sessionToken(req, cookieName);
    if (!token) throw new HttpError(401, 'Sign in to continue.');
    const result = await pool.query<Account>(`
      SELECT a.id, a.email FROM platform.accounts a
      JOIN platform.sessions s ON s.account_id = a.id
      WHERE s.token_hash = $1 AND s.expires_at > now()
    `, [tokenHash(token)]);
    const account = result.rows[0];
    if (!account) throw new HttpError(401, 'Sign in to continue.');
    res.locals.account = account;
    next();
  };
}
export const requireAccount = accountGuard(defaultCookie);

export function authRouter(cookieName = defaultCookie) {
  const router = Router();
  const throttle = rateLimit({
    windowMs: 15 * 60_000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
  });

  router.post('/signup', throttle, async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    const salt = randomBytes(16).toString('hex');
    const hash = await passwordHash(password, salt);
    const result = await pool.query<Account>(`
      INSERT INTO platform.accounts VALUES ($1, $2, $3)
      ON CONFLICT (email) DO NOTHING RETURNING id, email
    `, [randomUUID(), email, `${salt}:${hash.toString('hex')}`]);
    const account = result.rows[0];
    if (!account) throw new HttpError(409, 'An account already uses that email.');
    res.status(201);
    await createSession(account, res, cookieName);
  });

  router.post('/login', throttle, async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    const result = await pool.query<Account & { password_hash: string }>(
      'SELECT id, email, password_hash FROM platform.accounts WHERE email = $1', [email]);
    const account = result.rows[0];
    const [salt = '0'.repeat(32), expected = '0'.repeat(128)] = account?.password_hash.split(':') ?? [];
    const actual = await passwordHash(password, salt);
    if (!timingSafeEqual(actual, Buffer.from(expected, 'hex')) || !account) {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    await createSession({ id: account.id, email: account.email }, res, cookieName);
  });

  router.get('/session', accountGuard(cookieName), (_req, res) => res.json({ account: res.locals.account }));
  router.post('/logout', async (req, res) => {
    const token = sessionToken(req, cookieName);
    if (token) await pool.query('DELETE FROM platform.sessions WHERE token_hash = $1', [tokenHash(token)]);
    res.clearCookie(cookieName, cookieOptions).status(204).end();
  });
  return router;
}
