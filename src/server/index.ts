/** Local / self-hosted server: `npm run dev` or `npm start`. On Vercel, src/server/vercel.ts is used instead. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.js';
import { SleeperClient } from './sleeper.js';
import { createApp } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 3001);
const sleeperBase = process.env.SLEEPER_BASE_URL ?? 'https://api.sleeper.app/v1';

const db = await openDatabase();
console.log(
  process.env.DATABASE_URL || process.env.POSTGRES_URL
    ? 'Using Postgres from DATABASE_URL'
    : `Using embedded Postgres in ${process.env.PGLITE_DIR ?? './data/pglite'}`,
);
const app = createApp({
  db,
  sleeper: new SleeperClient(db, sleeperBase),
  secureCookies: process.env.COOKIE_SECURE === '1',
  // In production the bundled server lives in dist/server and the client in dist/client.
  clientDir: isProd ? path.resolve(here, '../client') : null,
});

app.listen(port, () => {
  console.log(`Mona Lisa API listening on http://localhost:${port}`);
});
