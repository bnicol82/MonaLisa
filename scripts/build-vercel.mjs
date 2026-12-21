/**
 * Writes a Vercel "Build Output API" bundle to .vercel/output:
 *   static/          the built web app (from dist/client)
 *   functions/api.func/  the Express API bundled into one file
 *   config.json      routes: /api/* → function, files, then the SPA fallback; the daily cron
 * Vercel uses .vercel/output as-is when the build command creates it.
 * Run after `vite build` (npm run build:vercel does both).
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, '.vercel/output');
const client = path.join(root, 'dist/client');
if (!fs.existsSync(path.join(client, 'index.html'))) throw new Error('Run `vite build` first (dist/client is missing).');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'functions/api.func'), { recursive: true });
fs.cpSync(client, path.join(out, 'static'), { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/server/vercel.ts')],
  outfile: path.join(out, 'functions/api.func/index.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // Bundled CommonJS dependencies (express, pg) still call require() for Node built-ins.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  // Never loaded on Vercel: the embedded database is only for local runs, pg-native is optional.
  external: ['@electric-sql/pglite', 'pg-native'],
  legalComments: 'none',
  logLevel: 'warning',
});

fs.writeFileSync(
  path.join(out, 'functions/api.func/.vc-config.json'),
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      maxDuration: 60,
    },
    null,
    2,
  ),
);
fs.writeFileSync(path.join(out, 'functions/api.func/package.json'), JSON.stringify({ type: 'module' }));

fs.writeFileSync(
  path.join(out, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        // The original path is also passed along, so the API can route even if Vercel hands it /api.
        { src: '^/api/(.*)$', dest: '/api?__path=$1' },
        { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
        // The service worker (phone alerts) must always be fresh.
        { src: '^/sw\\.js$', headers: { 'cache-control': 'no-cache' }, continue: true },
        { handle: 'filesystem' },
        // A file from an older version of the app (someone had it open during a deploy) is a 404,
        // never the page: the app sees the error and reloads itself onto the new version.
        { src: '^/assets/(.*)$', status: 404 },
        { src: '^/(.*)$', dest: '/index.html' },
      ],
      // Daily alerts run (lineup checks, draft day, overdue picks): 15:00 UTC = 10 AM Eastern.
      // Once a day works on every Vercel plan.
      crons: [{ path: '/api/cron/daily', schedule: '0 15 * * *' }],
      // Waiver turns can start when the last team's clock runs out with nobody in the app: check
      // every 15 minutes so the team that's up gets its phone alert (Schedules allow this on Hobby).
      schedules: {
        'waiver-turns': { schedule: '*/15 * * * *', path: '/api/cron/waivers', requestMethod: 'GET' },
      },
    },
    null,
    2,
  ),
);

const size = fs.statSync(path.join(out, 'functions/api.func/index.mjs')).size;
console.log(`.vercel/output ready (API bundle ${(size / 1024).toFixed(0)} KB)`);
