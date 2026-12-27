import { afterAll, beforeEach } from 'vitest';
import pg from 'pg';
import { pool } from '../../src/db/pool.js';
import { TEST_DATABASE_NAME } from './test-database.js';

// The container is started and migrated once in global-setup.ts, which also
// puts its address in DATABASE_URL before this file or the pool is loaded.
const hasTestDatabase = process.env.TEST_DATABASE_AVAILABLE === 'true';

/**
 * Empties the test database. Refuses to run against anything other than the
 * test container's database, so a misconfigured DATABASE_URL can never wipe
 * real data. It uses its own connection, because some tests replace
 * pool.query with a mock.
 */
export async function cleanupDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ name: string }>('SELECT current_database() AS name');
    const name = rows[0]?.name;
    if (name !== TEST_DATABASE_NAME) {
      throw new Error(
        `Refusing to empty database "${String(name)}": integration tests only clean "${TEST_DATABASE_NAME}".`,
      );
    }
    // A request's audit-log write can still be finishing after its response
    // was sent; if it holds a lock the TRUNCATE needs, Postgres reports a
    // deadlock (40P01). Try again rather than failing the next test.
    for (let attempt = 1; ; attempt++) {
      try {
        await client.query('TRUNCATE TABLE refresh_tokens, users RESTART IDENTITY CASCADE;');
        break;
      } catch (err) {
        const deadlock = (err as { code?: string }).code === '40P01';
        if (!deadlock || attempt >= 5) throw err;
        await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
      }
    }
  } finally {
    await client.end();
  }
}

beforeEach(async () => {
  if (hasTestDatabase) await cleanupDatabase();
});

afterAll(async () => {
  try {
    await pool.end();
  } catch {
    // Already closed.
  }
});
