#!/usr/bin/env bash
# Remote in-place deploy runner for the Cloud DEV account. Called through SSH after CI succeeds.
# Migrations are additive; on any deployment/smoke failure the previous code revision is restored.
set -Eeuo pipefail

target="${1:-}"
mode="${2:-deploy}"
[[ "$target" =~ ^[0-9a-f]{40}$ ]] || { echo "target must be a full commit SHA" >&2; exit 2; }
[[ "$mode" == deploy || "$mode" == rollback ]] || { echo "mode must be deploy or rollback" >&2; exit 2; }

repo="$HOME/fokus"
app="$repo/apps/cloud"
php_bin=php8.5
composer_bin=/usr/local/bin/composer
[[ -d "$repo/.git" && -f "$app/artisan" ]] || { echo "Cloud DEV checkout missing at $repo" >&2; exit 2; }
command -v "$php_bin" >/dev/null
[[ -x "$composer_bin" ]] || composer_bin="$(command -v composer)"
previous="$(git -C "$repo" rev-parse HEAD)"
maintenance=0
restore_failed=0

smoke() {
  curl --fail --silent --show-error --resolve dev.fokuscloud.com.br:443:127.0.0.1 \
    https://dev.fokuscloud.com.br/up >/dev/null
  curl --fail --silent --show-error --resolve dev.fokuscloud.com.br:443:127.0.0.1 \
    https://dev.fokuscloud.com.br/.well-known/openid-configuration |
    "$php_bin" -r '$d=json_decode(stream_get_contents(STDIN), true); exit(($d["issuer"] ?? "") === "https://dev.fokuscloud.com.br" ? 0 : 1);'
}

restore_previous() {
  status=$?
  trap - EXIT
  if [[ "$status" -eq 0 ]]; then return 0; fi
  set +e
  echo "Cloud DEV deploy failed; restoring previous code $previous." >&2
  git -C "$repo" reset --hard "$previous" || restore_failed=1
  cd "$app" || restore_failed=1
  "$php_bin" "$composer_bin" install --no-dev --optimize-autoloader --no-interaction --no-progress || restore_failed=1
  node "$app/tools/generate-fokus-law-assets.mjs" || restore_failed=1
  "$php_bin" artisan config:cache -q || restore_failed=1
  if [[ "$maintenance" -eq 1 ]]; then "$php_bin" artisan up || restore_failed=1; fi
  if [[ "$restore_failed" -eq 0 ]]; then smoke || restore_failed=1; fi
  if [[ "$restore_failed" -eq 1 ]]; then
    echo "Cloud DEV rollback or recovery from maintenance mode needs operator attention." >&2
  else
    echo "Previous code revision restored; no database rollback was attempted." >&2
  fi
  exit "$status"
}
trap restore_previous EXIT

git -C "$repo" fetch --quiet --no-tags origin develop
git -C "$repo" merge-base --is-ancestor "$target" FETCH_HEAD || {
  echo "target is not an ancestor of origin/develop; refusing Cloud DEV deploy/rollback." >&2
  exit 2
}
git -C "$repo" fetch --quiet --no-tags origin "$target"
git -C "$repo" cat-file -e "$target^{commit}"
git -C "$repo" reset --hard "$target"
cd "$app"
"$php_bin" "$composer_bin" install --no-dev --optimize-autoloader --no-interaction --no-progress
node "$app/tools/generate-fokus-law-assets.mjs"
if [[ "$mode" == deploy ]]; then
  "$php_bin" artisan down --retry=60
  maintenance=1
  "$php_bin" artisan migrate --force
fi
"$php_bin" artisan config:cache -q
if [[ "$maintenance" -eq 1 ]]; then
  "$php_bin" artisan up
  maintenance=0
fi
smoke
trap - EXIT
echo "Cloud DEV revision $target deployed and health-checked (mode=$mode; previous=$previous)."
