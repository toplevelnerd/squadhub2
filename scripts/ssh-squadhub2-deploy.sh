#!/usr/bin/env bash
set -euo pipefail

if [[ "$(hostname -s)" != vialiba || "$(id -un)" != gregor ]]; then
  echo "SquadHub2 deployment is restricted to gregor on vialiba." >&2
  exit 1
fi

command_text="${SSH_ORIGINAL_COMMAND:-}"
deploy_pattern='^deploy-squadhub2 ([0-9a-f]{40}) ([0-9]{1,20}-[0-9]{1,20})$'
rollback_pattern='^rollback-squadhub2 ([0-9]{1,20}-[0-9]{1,20})$'

if [[ "$command_text" =~ $deploy_pattern ]]; then
  action=deploy
  sha="${BASH_REMATCH[1]}"
  request_id="${BASH_REMATCH[2]}"
elif [[ "$command_text" =~ $rollback_pattern ]]; then
  action=rollback
  request_id="${BASH_REMATCH[1]}"
else
  echo "Invalid SquadHub2 SSH deploy command." >&2
  exit 1
fi

cd /data/apps/squadhub2/checkout
export GIT_TERMINAL_PROMPT=0
exec 9>.git/squadhub2-deploy.lock
flock -x 9

if [[ "$action" == deploy ]]; then
  [[ "$(git branch --show-current)" == main ]]
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || {
    echo "SquadHub2 checkout must be clean." >&2
    exit 1
  }
  git fetch origin refs/heads/main
  [[ "$(git rev-parse FETCH_HEAD)" == "$sha" ]] || {
    echo "main advanced; refusing stale release." >&2
    exit 1
  }
  git merge --ff-only "$sha"
  [[ "$(git rev-parse HEAD)" == "$sha" ]]
fi

exec /usr/local/bin/node scripts/squadhub2-release.mjs "$action" "$request_id" "${sha:-}"
