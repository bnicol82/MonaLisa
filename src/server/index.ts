import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db';
import { SleeperClient } from './sleeper';
import { createApp } from './app';

const here = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 3001);
const dbPath = process.env.DATABASE_PATH ?? './data/monalisa.db';
const sleeperBase = process.env.SLEEPER_BASE_URL ?? 'https://api.sleeper.app/v1';

const db = openDatabase(dbPath);
const sleeper = new SleeperClient(db, sleeperBase);
const app = createApp({
  db,
  sleeper,
  secureCookies: process.env.COOKIE_SECURE === '1',
  // In production the bundled server lives in dist/server and the client in dist/client.
  clientDir: isProd ? path.resolve(here, '../client') : null,
});

app.listen(port, () => {
  console.log(`Mona Lisa API listening on http://localhost:${port}`);
});
