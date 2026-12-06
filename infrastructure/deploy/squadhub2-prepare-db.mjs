import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = '/data/apps/squadhub2';
const sha = readFileSync(resolve(root, 'current/release.sha'), 'utf8').trim();
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Invalid deployed release SHA');

const raw = process.env.DATABASE_URL;
if (!raw) throw new Error('DATABASE_URL missing');
const url = new URL(raw);
const env = {
  ...process.env,
  PGHOST: url.hostname,
  PGPORT: url.port || '5432',
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
  PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
};
if (url.searchParams.has('sslmode')) env.PGSSLMODE = url.searchParams.get('sslmode');

const backup = resolve(root, 'backups', sha + '.dump');
if (!existsSync(backup)) {
  const dumped = spawnSync('/usr/bin/pg_dump', [
    '--format=custom', '--no-owner', '--file=' + backup,
  ], { env, stdio: 'inherit' });
  if (dumped.status !== 0) process.exit(dumped.status ?? 1);
}
const migrate = spawnSync('/usr/local/bin/node', [
  resolve(root, 'current/apps/backend/dist/db/migrate.js'),
], {
  cwd: resolve(root, 'current/apps/backend'),
  env: process.env,
  stdio: 'inherit',
});
process.exit(migrate.status ?? 1);
