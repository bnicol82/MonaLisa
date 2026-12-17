/**
 * The Express app as one Vercel serverless function. scripts/build-vercel.mjs bundles this
 * file into .vercel/output/functions/api.func and routes every /api/* request to it.
 * The database and Sleeper cache are created once per function instance and reused.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPgDatabase, type DB } from './db.js';
import { SleeperClient } from './sleeper.js';
import { createApp } from './app.js';

// Vercel passes plain Node requests and responses (no helpers): Express adds its own.
type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let handler: Handler | null = null;

function build(): Handler {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) {
    return (_req, res) => {
      res.statusCode = 503;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'The database isn’t connected yet. In Vercel, add Neon from the Storage tab, then redeploy.',
        }),
      );
    };
  }
  const db: DB = createPgDatabase(url);
  return createApp({
    db,
    sleeper: new SleeperClient(db, process.env.SLEEPER_BASE_URL ?? 'https://api.sleeper.app/v1'),
    secureCookies: true,
    clientDir: null, // Vercel serves the built web app itself
  }) as unknown as Handler;
}

/**
 * The route sends /api/<path> to the function as /api?__path=<path>. Depending on how Vercel
 * passes the URL along, the function sees either form, so put back the original path.
 */
export function restoreApiPath(rawUrl: string): string {
  const url = new URL(rawUrl, 'http://localhost');
  const captured = url.searchParams.get('__path');
  if (captured === null) return rawUrl;
  url.searchParams.delete('__path');
  const path = url.pathname.startsWith('/api/') ? url.pathname : `/api/${captured}`;
  const query = url.searchParams.toString();
  return query ? `${path}?${query}` : path;
}

export default function vercelHandler(req: IncomingMessage, res: ServerResponse): void {
  req.url = restoreApiPath(req.url ?? '/');
  handler ??= build();
  handler(req, res);
}
