#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Installed root-owned at /usr/local/sbin/deploy-squadhub2.
# App and migrations execute under squadhub2, not root.
ROOT=/data/apps/squadhub2
ENV_FILE=/etc/squadhub2/backend.env
NODE=/usr/local/bin/node
SERVICE=squadhub2-backend.service
HEALTH=http://127.0.0.1:3101/health/ready
APP_USER=squadhub2

mode="$1"
release_sha="$2"
checksum="${3:-}"

if [[ ! "$release_sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "invalid release sha" >&2
  exit 2
fi

exec 9>"$ROOT/.deploy.lock"
flock -x 9

current="$ROOT/current"
candidate="$ROOT/releases/$release_sha"
rollback_marker="$ROOT/rollbacks/$release_sha"
archive="$ROOT/incoming/$release_sha.tar.gz"

switch_current() {
  local target="$1" next="$ROOT/.current-next-$release_sha"
  rm -f -- "$next"
  ln -s -- "$target" "$next"
  mv -Tf -- "$next" "$current"
}

wait_ready() {
  local try
  for try in {1..15}; do
    if curl --silent --show-error --fail --max-time 3 "$HEALTH" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

restore_previous() {
  local previous=""
  if [[ -f "$rollback_marker" ]]; then
    previous="$(cat "$rollback_marker")"
  fi
  if [[ -n "$previous" && -d "$previous" ]]; then
    switch_current "$previous"
    systemctl restart "$SERVICE"
    wait_ready
    echo "ROLLBACK_OK $release_sha"
  else
    systemctl stop "$SERVICE" || true
    rm -f -- "$current"
    echo "ROLLBACK_NO_PREVIOUS $release_sha" >&2
  fi
}

if [[ "$mode" == rollback ]]; then
  if [[ ! -f "$rollback_marker" || ! -L "$current" ||
        "$(readlink "$current")" != "$candidate" ]]; then
    echo "rollback rejected: deployed release is no longer current" >&2
    exit 1
  fi
  restore_previous
  exit 0
fi

if [[ "$mode" != deploy ]]; then
  echo "usage: deploy-squadhub2 {deploy SHA SHA256|rollback SHA}" >&2
  exit 2
fi
if [[ ! "$checksum" =~ ^[0-9a-f]{64}$ ]]; then
  echo "invalid artifact checksum" >&2
  exit 2
fi
if [[ -e "$current" && ! -L "$current" ]]; then
  echo "$current must be a symlink; legacy directory requires a one-time controlled migration" >&2
  exit 1
fi
if [[ ! -f "$archive" || -L "$archive" || ! -f "$ENV_FILE" ]]; then
  echo "missing release archive or $ENV_FILE" >&2
  exit 1
fi
if [[ ! -x "$NODE" ]] || ! command -v pg_dump >/dev/null; then
  echo "Node 22+ and pg_dump are required on the deployment host" >&2
  exit 1
fi
# Copy mutable uploads into root-owned staging before validating them.
# The upload user cannot change the staged file during verification.
install -d -o root -g "$APP_USER" -m 0750 "$ROOT/staging"
staged_archive="$ROOT/staging/$release_sha.tar.gz"
install -o root -g "$APP_USER" -m 0640 -- "$archive" "$staged_archive"
trap 'rm -f -- "$staged_archive"' EXIT
if [[ "$(sha256sum "$staged_archive" | cut -d ' ' -f 1)" != "$checksum" ]]; then
  echo "archive checksum mismatch" >&2
  exit 1
fi

while IFS= read -r entry; do
  case "$entry" in
    /*|../*|*/../*|*/..)
      echo "unsafe archive entry" >&2
      exit 1
      ;;
  esac
done < <(runuser -u "$APP_USER" -- tar -tzf "$staged_archive")

if [[ -e "$candidate" ]]; then
  if [[ -L "$current" && "$(readlink "$current")" == "$candidate" ]]; then
    echo "ALREADY_CURRENT $release_sha"
    exit 0
  fi
  # Retry after a failed, inactive release. Never overwrite an active release.
  rm -rf --one-file-system -- "$candidate"
fi

mkdir -p "$ROOT/releases" "$ROOT/rollbacks"
# Never extract uploaded content as root: archives can contain symlinks and
# hardlinks. The unprivileged application user owns the unpacked release.
install -d -o "$APP_USER" -g "$APP_USER" -m 0755 "$candidate"
runuser -u "$APP_USER" -- tar -xzf "$staged_archive" -C "$candidate" \
  --no-same-owner --no-same-permissions
runuser -u "$APP_USER" -- chmod -R a+rX "$candidate"
test -f "$candidate/apps/backend/dist/server.js"
test -f "$candidate/apps/backend/dist/db/migrate.js"
test -f "$candidate/apps/backend/migrations/0001_catalog.sql"
test -f "$candidate/apps/admin/dist/index.html"
test -f "$candidate/apps/admin/dist/deployment.json"
test "$(cat "$candidate/release.sha")" = "$release_sha"

# A snapshot is taken before schema changes. SQL rollback is not automatic.
install -d -o "$APP_USER" -g "$APP_USER" -m 0700 "$ROOT/backups"
# Credentials are injected only into the backup process environment,
# never passed as a command-line connection string visible in process listings.
runuser -u "$APP_USER" -- "$NODE" --env-file="$ENV_FILE" -e '
  const { spawnSync } = require("node:child_process");
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is required");
  const db = new URL(raw);
  const env = {
    ...process.env,
    PGHOST: db.hostname,
    PGPORT: db.port || "5432",
    PGUSER: decodeURIComponent(db.username),
    PGPASSWORD: decodeURIComponent(db.password),
    PGDATABASE: decodeURIComponent(db.pathname.slice(1)),
  };
  if (db.searchParams.has("sslmode")) {
    env.PGSSLMODE = db.searchParams.get("sslmode");
  }
  const result = spawnSync("pg_dump", [
    "--format=custom", "--no-owner", "--file=" + process.argv[1]
  ], { env, stdio: "inherit" });
  process.exit(result.status ?? 1);
' "$ROOT/backups/$release_sha.dump"

(
  cd "$candidate/apps/backend"
  runuser -u "$APP_USER" -- "$NODE" --env-file="$ENV_FILE" dist/db/migrate.js
)

previous=""
if [[ -L "$current" ]]; then
  previous="$(readlink "$current")"
  if [[ "$previous" != "$ROOT/"* || ! -d "$previous" ]]; then
    echo "current symlink points to an untrusted or missing previous release" >&2
    exit 1
  fi
fi
printf '%s\n' "$previous" > "$rollback_marker"

switch_current "$candidate"
if ! systemctl restart "$SERVICE"; then
  restore_previous
  exit 1
fi
if ! wait_ready; then
  echo "Backend readiness failed; restoring last release" >&2
  restore_previous
  exit 1
fi
echo "DEPLOY_OK $release_sha"
