import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');

const pool = new pg.Pool({ connectionString });
const client = await pool.connect();

try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(73423350)');
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY,
      sha256 text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const directory = join(process.cwd(), 'migrations');
  const filenames = (await readdir(directory))
    .filter((name) => /^\d+_[a-z][\w-]*\.sql$/.test(name))
    .sort();

  for (const filename of filenames) {
    const sql = await readFile(join(directory, filename), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const existing = await client.query<{ sha256: string }>(
      'SELECT sha256 FROM schema_migrations WHERE filename = $1',
      [filename],
    );

    if (existing.rows[0]) {
      if (existing.rows[0].sha256 !== checksum) {
        throw new Error(`Migration changed after application: ${filename}`);
      }
      continue;
    }

    await client.query(sql);
    await client.query(
      'INSERT INTO schema_migrations (filename, sha256) VALUES ($1, $2)',
      [filename, checksum],
    );
    console.info('Applied migration:', filename);
  }

  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
