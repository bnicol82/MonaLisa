import { restoreApiPath } from '../src/server/vercel';

describe('Vercel API routing', () => {
  it('puts back the path when the function sees the rewritten URL', () => {
    expect(restoreApiPath('/api?__path=leagues/abc/scores')).toBe('/api/leagues/abc/scores');
    expect(restoreApiPath('/api?__path=players&q=allen&pos=QB')).toBe('/api/players?q=allen&pos=QB');
    expect(restoreApiPath('/api?__path=health')).toBe('/api/health');
  });

  it('keeps the original URL when Vercel passes it through', () => {
    expect(restoreApiPath('/api/leagues/abc?__path=leagues/abc')).toBe('/api/leagues/abc');
    expect(restoreApiPath('/api/players?q=allen&__path=players')).toBe('/api/players?q=allen');
    expect(restoreApiPath('/api/health')).toBe('/api/health');
  });
});

describe('Vercel function without a database', () => {
  it('answers with a setup hint instead of crashing', async () => {
    const saved = { DATABASE_URL: process.env.DATABASE_URL, POSTGRES_URL: process.env.POSTGRES_URL };
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    try {
      const { default: handler } = await import('../src/server/vercel');
      const http = await import('node:http');
      const server = http.createServer(handler).listen(0);
      const { port } = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${port}/api?__path=health`);
      server.close();
      expect(res.status).toBe(503);
      expect((await res.json()).error).toMatch(/Neon/);
    } finally {
      for (const [key, value] of Object.entries(saved)) if (value !== undefined) process.env[key] = value;
    }
  });
});
