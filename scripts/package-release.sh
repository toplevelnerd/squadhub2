#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

archive="$1"
sha="$2"
if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "release SHA must be a 40-character Git commit hash" >&2
  exit 2
fi

test -f apps/backend/dist/server.js
test -f apps/backend/dist/db/migrate.js
test -f apps/backend/migrations/0001_catalog.sql
test -f apps/admin/dist/index.html
test -d node_modules/pg
test -d node_modules/fastify
test -d node_modules/zod

stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/apps/backend" "$stage/apps/admin"

cp package.json package-lock.json "$stage/"
cp apps/backend/package.json "$stage/apps/backend/"
cp -a apps/backend/dist apps/backend/migrations "$stage/apps/backend/"
cp -a apps/admin/dist "$stage/apps/admin/"
cp -a node_modules "$stage/"

printf '%s\n' "$sha" > "$stage/release.sha"
printf '{"sha":"%s"}\n' "$sha" > "$stage/apps/admin/dist/deployment.json"
sed -i "s/__SQUADHUB_RELEASE_SHA__/$sha/" "$stage/apps/admin/dist/index.html"
grep -Fq "name=\"squadhub-release\" content=\"$sha\"" "$stage/apps/admin/dist/index.html"

# Staging is created under umask 077. Ensure the published runtime is
# traversable/readable by the DynamicUser backend and the nginx www-data user.
# Keep existing executable bits (e.g. native tools) unchanged.
chmod -R a+rX "$stage"

tar -czf "$archive" -C "$stage" .
test -s "$archive"
echo "PACKAGE_OK $sha $(sha256sum "$archive" | cut -d ' ' -f 1)"
