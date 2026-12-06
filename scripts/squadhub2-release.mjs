import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync,
  readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = '/data/apps/squadhub2';
const releases = join(root, 'releases');
const current = join(root, 'current');
const rollbackFile = join(root, 'checkout/.git/squadhub2-rollback.json');
const baseUrl = 'https://github.com/toplevelnerd/squadhub2/releases/download/';

function command(cmd, args, options = {}) {
  return execFileSync(cmd, args, { stdio: 'inherit', ...options });
}

function active() {
  if (!existsSync(current) || !lstatSync(current).isSymbolicLink()) {
    throw new Error('current must be a release symlink');
  }
  const destination = resolve(dirname(current), readlinkSync(current));
  if (dirname(destination) !== releases || !existsSync(destination)) {
    throw new Error('current points outside the SquadHub2 release directory');
  }
  return destination;
}

function switchTo(directory) {
  const next = join(root, '.next-current-' + process.pid);
  symlinkSync(directory, next, 'dir');
  renameSync(next, current);
}

function verifyLocalHealth() {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    try {
      command('curl', ['-fsS', '--max-time', '3',
        'http://127.0.0.1:3101/health/ready'], { stdio: 'ignore' });
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    }
  }
  throw new Error('SquadHub2 readiness did not recover');
}

function restartBackend() {
  command('sudo', ['-n', '/usr/bin/systemctl',
    'restart', 'squadhub2-backend.service']);
  verifyLocalHealth();
}

function rollback(requestId) {
  if (!existsSync(rollbackFile)) {
    console.log('Nothing to roll back');
    return;
  }
  const state = JSON.parse(readFileSync(rollbackFile, 'utf8'));
  if (state.requestId !== requestId) {
    throw new Error('Rollback rejected: different request');
  }
  if (dirname(state.previous) !== releases || !existsSync(state.previous)) {
    throw new Error('Rollback target missing or outside release directory');
  }
  const activeRelease = active();
  if (activeRelease === state.deployed) {
    switchTo(state.previous);
  } else if (activeRelease !== state.previous) {
    throw new Error('Rollback rejected: unrelated release is active');
  }
  // A failed local rollback may have already restored the symlink but not
  // restarted the service. Retrying must complete the service restart.
  restartBackend();
  rmSync(rollbackFile);
  console.log('ROLLBACK_OK', requestId);
}

function deploy(requestId, sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Invalid Git SHA');
  const checkout = '/data/apps/squadhub2/checkout';
  const currentSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: checkout, encoding: 'utf8',
  }).trim();
  if (currentSha !== sha) throw new Error('Checkout does not match validated main');

  const previous = active();
  const destination = join(releases, sha);
  if (previous === destination) {
    console.log('Release already current:', sha);
    return;
  }
  if (existsSync(destination)) {
    throw new Error('Existing inactive release requires manual inspection');
  }

  const downloadDir = mkdtempSync(join(releases, '.download-'));
  const staging = mkdtempSync(join(releases, '.incoming-'));
  const archivePath = join(downloadDir, 'squadhub2-release.tar.gz');
  const manifestPath = join(downloadDir, 'release.json');
  try {
    const url = baseUrl + 'deploy-' + sha + '/';
    command('curl', ['-fSL', '--retry', '2', '--max-time', '180',
      '-o', manifestPath, url + 'release.json']);
    command('curl', ['-fSL', '--retry', '2', '--max-time', '180',
      '-o', archivePath, url + 'squadhub2-release.tar.gz']);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (
      manifest.schemaVersion !== 1 ||
      manifest.sourceSha !== sha ||
      !/^[0-9a-f]{64}$/.test(manifest.sha256)
    ) throw new Error('Untrusted release manifest');
    const actualHash = createHash('sha256').update(readFileSync(archivePath)).digest('hex');
    if (actualHash !== manifest.sha256) throw new Error('Release checksum mismatch');

    // Python data-filter blocks path traversal, escaping links, special files,
    // and dangerous archive metadata. Extraction runs as gregor, never root.
    const python = [
      'import sys,tarfile',
      'with tarfile.open(sys.argv[1], "r:gz") as tar:',
      '    tar.extractall(path=sys.argv[2], filter="data")',
    ].join('\n');
    command('python3', ['-c', python, archivePath, staging]);

    for (const item of [
      'apps/backend/dist/server.js',
      'apps/backend/dist/db/migrate.js',
      'apps/backend/migrations/0001_catalog.sql',
      'apps/admin/dist/index.html',
      'apps/admin/dist/deployment.json',
      'node_modules/pg/package.json',
    ]) {
      if (!existsSync(join(staging, item))) throw new Error('Incomplete release: ' + item);
    }
    if (readFileSync(join(staging, 'release.sha'), 'utf8').trim() !== sha) {
      throw new Error('Release SHA mismatch');
    }
    const web = JSON.parse(readFileSync(join(staging, 'apps/admin/dist/deployment.json'), 'utf8'));
    if (web.sha !== sha) throw new Error('PWA version mismatch');

    chmodSync(staging, 0o755);
    renameSync(staging, destination);

    // The fixed one-shot migration unit takes a pg_dump before applying SQL.
    // It is the only additional systemd privilege alongside backend restart.
    writeFileSync(rollbackFile, JSON.stringify({
      requestId, deployed: destination, previous,
    }), { mode: 0o600 });
    switchTo(destination);
    try {
      command('sudo', ['-n', '/usr/bin/systemctl',
        'start', 'squadhub2-db-prepare.service']);
      restartBackend();
    } catch (error) {
      switchTo(previous);
      // Retain rollback state until the previous service is actually running.
      // The caller can then retry the same rollback request if sudo/health
      // temporarily prevents the restart.
      restartBackend();
      rmSync(rollbackFile, { force: true });
      throw error;
    }
    console.log('SQUADHUB_DEPLOY_OK', sha);
  } finally {
    rmSync(downloadDir, { recursive: true, force: true });
    rmSync(staging, { recursive: true, force: true });
  }
}

const [action, requestId, sha] = process.argv.slice(2);
if (!/^[0-9]{1,20}-[0-9]{1,20}$/.test(requestId ?? '')) {
  throw new Error('Invalid deploy request ID');
}
if (action === 'deploy') deploy(requestId, sha);
else if (action === 'rollback') rollback(requestId);
else throw new Error('Invalid deploy action');
