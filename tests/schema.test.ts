import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPgliteDatabase, isLockConflict, SCHEMA_VERSION } from '../src/server/db';

describe('database schema on start-up', () => {
  it('records the schema version and skips the script while it matches', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mona-schema-'));
    try {
      const first = await createPgliteDatabase(dir);
      const rows = await first.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'schema_version'`);
      expect(rows[0]?.value).toBe(SCHEMA_VERSION);
      // Take a column away behind the app's back: if the next start reran the script, it would come back.
      await first.query('ALTER TABLE teams DROP COLUMN motto');
      await first.close();

      const second = await createPgliteDatabase(dir);
      const cols = async (db: typeof second) =>
        (await db.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_name = 'teams'`,
        )).map((r) => r.column_name);
      expect(await cols(second)).not.toContain('motto');
      // An older recorded version (a deploy that changed the schema) runs the script again.
      await second.query(`UPDATE app_settings SET value = 'older' WHERE key = 'schema_version'`);
      await second.close();

      const third = await createPgliteDatabase(dir);
      expect(await cols(third)).toContain('motto');
      const after = await third.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'schema_version'`);
      expect(after[0]?.value).toBe(SCHEMA_VERSION);
      await third.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    // Three database starts: slow while the other test files are running.
  }, 30_000);

  it('treats deadlocks and lock timeouts as safe to retry', () => {
    expect(isLockConflict({ code: '40P01' })).toBe(true);
    expect(isLockConflict({ code: '55P03' })).toBe(true);
    expect(isLockConflict({ code: '23505' })).toBe(false);
    expect(isLockConflict(new Error('boom'))).toBe(false);
  });
});
