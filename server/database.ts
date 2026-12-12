import pg, { type PoolClient } from 'pg';
import { schema } from './schema.ts';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: process.env.VERCEL ? 5 : 12,
  connectionTimeoutMillis: 5_000,
  query_timeout: 15_000,
});
pool.on('error', () => console.error('Idle database connection failed'));

export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '12s'");
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function initDatabase(connectionString: string) {
  const db = new pg.Client({ connectionString, connectionTimeoutMillis: 8_000 });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(72641031)');
    await db.query(schema);
    await db.query('COMMIT');
  } finally {
    await db.end();
  }
}
