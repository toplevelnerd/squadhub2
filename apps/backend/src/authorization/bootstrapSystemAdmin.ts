import pg from 'pg';

const [issuer, subject] = process.argv.slice(2);
if (!issuer?.startsWith('https://') || !subject?.trim()) {
  throw new Error('Usage: npm run auth:bootstrap-admin -- <OIDC_ISSUER> <verified provider subject>');
}
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL required');

const pool = new pg.Pool({ connectionString });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const existing = await client.query<{ user_id: string }>(
    'SELECT user_id FROM user_identities WHERE issuer = $1 AND subject = $2 FOR UPDATE',
    [issuer, subject],
  );
  let userId = existing.rows[0]?.user_id;
  if (!userId) {
    const user = await client.query<{ id: string }>('INSERT INTO app_users DEFAULT VALUES RETURNING id');
    userId = user.rows[0].id;
    await client.query(
      'INSERT INTO user_identities (user_id, issuer, subject) VALUES ($1, $2, $3)',
      [userId, issuer, subject],
    );
  }
  await client.query(
    'INSERT INTO system_administrators (user_id) VALUES ($1) ON CONFLICT DO NOTHING',
    [userId],
  );
  await client.query('COMMIT');
  console.info('System administrator provisioned for identity:', issuer, subject);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
