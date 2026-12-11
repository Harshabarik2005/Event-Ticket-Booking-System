import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';

const loopback = '127.0.0.1';

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, loopback, resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function createTestSchema(connectionString) {
  const schema = `ticket_test_${randomUUID().replaceAll('-', '')}`;
  const scopedUrl = new URL(connectionString);
  scopedUrl.searchParams.set('options', `-c search_path=${schema}`);
  const pool = new pg.Pool({ connectionString: scopedUrl.href });
  try {
    await pool.query(`CREATE SCHEMA ${schema}`);
  } catch (error) {
    await pool.end();
    throw error;
  }
  return {
    pool,
    async close() {
      try {
        await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      } finally {
        await pool.end();
      }
    },
  };
}

export async function createTestDatabase() {
  if (process.env.TEST_DATABASE_URL) return createTestSchema(process.env.TEST_DATABASE_URL);

  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const port = await availablePort();
  const databaseDir = await mkdtemp(join(tmpdir(), 'ticket-postgres-'));
  const password = randomUUID();
  const cluster = new EmbeddedPostgres({
    databaseDir, port, password, persistent: false,
    postgresFlags: ['-h', loopback],
    onLog() {},
  });
  try {
    await cluster.initialise();
    await cluster.start();
  } catch (error) {
    await rm(databaseDir, { recursive: true, force: true });
    throw error;
  }
  const pool = new pg.Pool({ host: loopback, port, user: 'postgres', password, database: 'postgres' });
  return {
    pool,
    async close() {
      try {
        await pool.end();
      } finally {
        await cluster.stop();
      }
    },
  };
}
