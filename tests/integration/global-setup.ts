import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { TEST_DATABASE_NAME, UNREACHABLE_DATABASE_URL } from './test-database.js';

/**
 * Runs once, before any test file (and so before src/db/pool.ts) is loaded.
 *
 * The connection pool reads DATABASE_URL when it is first imported, so the
 * container's address has to be in process.env before then. Setting it later,
 * in a beforeAll hook, left the pool pointing at the DATABASE_URL in .env: the
 * developer's own database, which the tests then migrated and emptied.
 */
let container: StartedPostgreSqlContainer | null = null;

export async function setup(): Promise<void> {
  try {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase(TEST_DATABASE_NAME)
      .withUsername('postgres')
      .withPassword('postgres')
      .start();
  } catch (err) {
    // No Docker: tests that mock their repositories still run, and anything
    // that does reach for a database fails instead of finding the real one.
    process.env.DATABASE_URL = UNREACHABLE_DATABASE_URL;
    process.env.TEST_DATABASE_AVAILABLE = 'false';
    process.stderr.write(
      `[integration] Docker/Testcontainers unavailable, no database for this run: ${String(err)}\n`,
    );
    return;
  }

  const url = container.getConnectionUri();
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: 'drizzle' });
  } finally {
    await pool.end();
  }

  process.env.DATABASE_URL = url;
  process.env.TEST_DATABASE_AVAILABLE = 'true';
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
