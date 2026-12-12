import { initDatabase } from './database.ts';
if (!process.env.DATABASE_URL) throw Error('Set DATABASE_URL before migrating.');
await initDatabase(process.env.DATABASE_URL);
