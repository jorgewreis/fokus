#!/usr/bin/env bash
set -Eeuo pipefail
set +x

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
run_id="$(date -u +%Y%m%dt%H%M%sz | tr '[:upper:]' '[:lower:]')-$$"
project="fokus-law-test-rei517-$run_id"
report_root="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/fokus-law-test-runs"
report_dir="$report_root/$run_id"
compose_file="$repo_root/infra/law/test/compose.yaml"
container_id=""
result=1
cleanup_started=0

mkdir -p "$report_dir"
cat > "$report_dir/manifest.txt" <<EOF
Run ID: $run_id
Owner: REI-517 integration runner
Purpose: MySQL migration, expedition lifecycle, authorization-denial, tenant/confidentiality, audit, and backup/restore checks
Expected resources: one uniquely named MySQL container, one project network, one project volume
Consumer: scripts/test/run-law-api-mysql-integration.sh (foreground runner)
Evidence directory: $report_dir
Started at: $(date -u +%FT%TZ)
Secret handling: database passwords generated in process memory; not written to Git or report files
Status: creation intended
EOF

export LAW_TEST_RUN_ID="rei517-$run_id"
export LAW_TEST_DATABASE="fokus_law_test"
export LAW_TEST_DB_USER="fokus_law_test"
export LAW_TEST_DB_PASSWORD="$(openssl rand -hex 32)"
export LAW_TEST_ROOT_PASSWORD="$(openssl rand -hex 32)"
export LAW_DATABASE_HOST="127.0.0.1"
export LAW_DATABASE_NAME="$LAW_TEST_DATABASE"
export LAW_DATABASE_USER="$LAW_TEST_DB_USER"
export LAW_DATABASE_PASSWORD="$LAW_TEST_DB_PASSWORD"
export NODE_ENV="test"

# Always target the local daemon: Git Bash on Windows reaches Docker Desktop through a named pipe.
case "$(uname -s)" in
  MINGW*|MSYS*) docker_endpoint="npipe:////./pipe/docker_engine" ;;
  *) docker_endpoint="unix:///var/run/docker.sock" ;;
esac

docker_local() {
  env -u DOCKER_HOST -u DOCKER_CONTEXT -u DOCKER_TLS -u DOCKER_TLS_VERIFY -u DOCKER_CERT_PATH \
    docker --host="$docker_endpoint" "$@"
}
compose() {
  docker_local compose --project-name "$project" --file "$compose_file" "$@"
}

cleanup() {
  result=$?
  if [ "$cleanup_started" = 1 ]; then exit "$result"; fi
  cleanup_started=1
  trap - EXIT
  set +e
  if [ "$result" -ne 0 ] && [ -s "$report_dir/compose-up.log" ]; then
    printf 'MySQL container startup failed; final Compose output follows:\n' >&2
    tail -n 60 "$report_dir/compose-up.log" >&2
  fi
  if [ "$result" -ne 0 ]; then
    for evidence_log in migration-preview.log migrations.log schema-snapshot.log seed.log suite-migrations.log suite-seed.log mysql-tests.log; do
      if [ -s "$report_dir/$evidence_log" ]; then
        printf 'MySQL integration failed; %s follows:\n' "$evidence_log" >&2
        tail -n 100 "$report_dir/$evidence_log" >&2
      fi
    done
  fi
  if [ -n "$container_id" ]; then
    compose logs --no-color mysql > "$report_dir/mysql.log" 2>&1
  fi
  compose down --volumes --remove-orphans >> "$report_dir/cleanup.log" 2>&1
  cleanup_result=$?
  remaining_containers="$(docker_local ps -aq --filter "label=com.docker.compose.project=$project" 2>/dev/null)"
  remaining_volumes="$(docker_local volume ls -q --filter "label=com.docker.compose.project=$project" 2>/dev/null)"
  remaining_networks="$(docker_local network ls -q --filter "label=com.docker.compose.project=$project" 2>/dev/null)"
  {
    printf '\nFinished at: %s\n' "$(date -u +%FT%TZ)"
    printf 'Exit status before cleanup: %s\n' "$result"
    printf 'Compose cleanup status: %s\n' "$cleanup_result"
    printf 'Remaining owned containers: %s\n' "${remaining_containers:-none}"
    printf 'Remaining owned volumes: %s\n' "${remaining_volumes:-none}"
    printf 'Remaining owned networks: %s\n' "${remaining_networks:-none}"
  } >> "$report_dir/manifest.txt"
  if [ "$cleanup_result" -ne 0 ] || [ -n "$remaining_containers$remaining_volumes$remaining_networks" ]; then
    printf 'Test resource cleanup needs review. Evidence: %s\n' "$report_dir" >&2
    result=1
  fi
  if [ -f "$report_dir/backup.sql" ]; then
    sha256sum "$report_dir/backup.sql" > "$report_dir/backup.sha256"
  fi
  find "$report_dir" -maxdepth 1 -type f -printf '%f %s bytes\n' | sort > "$report_dir/evidence-index.txt"
  printf 'MySQL integration evidence: %s\n' "$report_dir"
  exit "$result"
}
trap cleanup EXIT

cd "$repo_root"
docker_local info --format '{{.ServerVersion}}' > "$report_dir/docker-version.txt"
compose up --detach --wait --wait-timeout 300 mysql > "$report_dir/compose-up.log" 2>&1
container_id="$(compose ps --quiet mysql)"
if [ -z "$container_id" ]; then
  printf 'The isolated MySQL container was not created.\n' >&2
  exit 1
fi
docker_local inspect --format '{{.Id}} {{index .Config.Labels "com.fokus.test.owner"}} {{index .Config.Labels "com.fokus.test.run-id"}} {{index .Config.Labels "com.docker.compose.project"}}' "$container_id" >> "$report_dir/manifest.txt"
container_owner="$(docker_local inspect --format '{{index .Config.Labels "com.fokus.test.owner"}}' "$container_id")"
container_run_id="$(docker_local inspect --format '{{index .Config.Labels "com.fokus.test.run-id"}}' "$container_id")"
if [ "$container_owner" != "rei-517" ] || [ "$container_run_id" != "$LAW_TEST_RUN_ID" ]; then
  printf 'The created MySQL container labels did not match this run.\n' >&2
  exit 1
fi
docker_local volume ls -q --filter "label=com.docker.compose.project=$project" >> "$report_dir/manifest.txt"
docker_local network ls -q --filter "label=com.docker.compose.project=$project" >> "$report_dir/manifest.txt"

port_mapping="$(compose port mysql 3306)"
export LAW_DATABASE_PORT="${port_mapping##*:}"
export LAW_MYSQL_INTEGRATION=1

preview_user=fokus_law_preview
preview_password="$(openssl rand -hex 32)"
legacy_database=fokus_law_preview_legacy
all_migrations="$report_dir/expected-migration-list.txt"
find apps/law-api/database/migrations -maxdepth 1 -name '*.sql' -printf '%f\n' | LC_ALL=C sort > "$all_migrations"
first_migration="$(head -n 1 "$all_migrations")"
test -n "$first_migration"
compose exec --no-TTY mysql sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root' <<SQL
CREATE DATABASE $legacy_database;
CREATE TABLE $legacy_database.law_schema_migrations (
  migration_name VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);
INSERT INTO $legacy_database.law_schema_migrations (migration_name) VALUES ('$first_migration');
CREATE USER '$preview_user'@'%' IDENTIFIED BY '$preview_password';
GRANT SELECT ON $LAW_TEST_DATABASE.* TO '$preview_user'@'%';
GRANT SELECT ON $legacy_database.* TO '$preview_user'@'%';
SQL

schema_snapshot() {
  compose exec --no-TTY mysql sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --no-data --skip-dump-date "$1"' sh "$1"
}
check_migration_preview() {
  local state="$1" database="$2" expected="$3"
  schema_snapshot "$database" > "$report_dir/$state-schema-before.sql"
  (
    cd apps/law-api
    LAW_DATABASE_NAME="$database" LAW_DATABASE_USER="$preview_user" LAW_DATABASE_PASSWORD="$preview_password" \
      node --import tsx scripts/migrate.ts --list
  ) > "$report_dir/$state-migration-list.txt" 2>> "$report_dir/migration-preview.log"
  diff -u "$expected" "$report_dir/$state-migration-list.txt"
  schema_snapshot "$database" > "$report_dir/$state-schema-after.sql"
  cmp "$report_dir/$state-schema-before.sql" "$report_dir/$state-schema-after.sql"
  printf 'Read-only migration preview verified without schema changes: %s\n' "$state" | tee -a "$report_dir/migration-preview.log"
}

tail -n +2 "$all_migrations" > "$report_dir/expected-legacy-migration-list.txt"
check_migration_preview empty "$LAW_TEST_DATABASE" "$all_migrations"
check_migration_preview legacy "$legacy_database" "$report_dir/expected-legacy-migration-list.txt"
# Trava de dados (REI-926): a mesma instalação com --protect-data. Num banco com tabelas, uma migração que apaga é
# recusada na conferência (conta só de leitura) e na aplicação, mesmo com a linha de contrato, sem mudar nada.
# O npm pode instalar o tsx na raiz ou em apps/law-api; quem sabe o lugar é a resolução feita a partir da API.
tsx_loader="$(cd "$repo_root/apps/law-api" && node -p 'require.resolve("tsx")')"
migrate_from() { # $1 = pasta com database/migrations; o resto são variáveis e argumentos
  local from="$1"; shift
  (cd "$from" && env "$@" node --import "$tsx_loader" "$repo_root/apps/law-api/scripts/migrate.ts" ${MIGRATE_FLAG:-})
}
check_as_preview=("LAW_DATABASE_USER=$preview_user" "LAW_DATABASE_PASSWORD=$preview_password")
test "$(MIGRATE_FLAG=--check-data migrate_from apps/law-api "${check_as_preview[@]}")" = novo
MIGRATE_FLAG=--protect-data migrate_from apps/law-api "NODE_ENV=test" > "$report_dir/migrations.log" 2>&1
test "$(MIGRATE_FLAG=--check-data migrate_from apps/law-api "${check_as_preview[@]}")" = com-dados
unsafe_dir="$report_dir/unsafe"
mkdir -p "$unsafe_dir/database"
cp -r apps/law-api/database/migrations "$unsafe_dir/database/migrations"
printf -- '-- contrato: teste da trava\nALTER TABLE law_organizations DROP COLUMN display_name;\n' > "$unsafe_dir/database/migrations/900_unsafe.sql"
schema_snapshot "$LAW_TEST_DATABASE" > "$report_dir/unsafe-schema-before.sql"
for flag in --check-data --protect-data; do
  if [ "$flag" = --check-data ]; then as=("${check_as_preview[@]}"); else as=("NODE_ENV=test"); fi
  if MIGRATE_FLAG="$flag" migrate_from "$unsafe_dir" "${as[@]}" > "$report_dir/unsafe.log" 2>&1; then
    printf 'A trava de dados aceitou uma migração que apaga (%s).\n' "$flag" >&2; exit 1
  fi
  grep -q 'Trava de dados' "$report_dir/unsafe.log"
done
schema_snapshot "$LAW_TEST_DATABASE" > "$report_dir/unsafe-schema-after.sql"
cmp "$report_dir/unsafe-schema-before.sql" "$report_dir/unsafe-schema-after.sql"
rm -rf "$unsafe_dir"
printf 'Trava de dados conferida no MySQL.\n'
cat "$report_dir/migrations.log"
check_migration_preview current "$LAW_TEST_DATABASE" /dev/null
# Snapshot versionado do schema (REI-844): o banco recém-migrado do zero tem de bater com database/schema.snapshot.txt.
# Na divergência, o texto gerado vai inteiro para o log, entre marcas, para ser conferido e commitado junto da migração.
if ! (cd apps/law-api && node --import tsx scripts/schema-snapshot.ts --output "$report_dir/schema.generated.txt") 2> "$report_dir/schema-snapshot.log"; then
  cat "$report_dir/schema-snapshot.log" >&2
  printf '=== BEGIN GENERATED SCHEMA SNAPSHOT ===\n' >&2
  cat "$report_dir/schema.generated.txt" >&2
  printf '=== END GENERATED SCHEMA SNAPSHOT ===\n' >&2
  exit 1
fi
cat "$report_dir/schema-snapshot.log"
node apps/law-api/scripts/seed-synthetic-test.mjs > "$report_dir/seed.log" 2>&1
cat "$report_dir/seed.log"
# A convenção cobre as suítes de integração. A marca de execução inclui também suítes híbridas com nome histórico.
mapfile -t specs < <(
  cd apps/law-api
  { find test -maxdepth 1 -name '*.integration.test.ts' -print; grep -l 'LAW_MYSQL_INTEGRATION' test/*.test.ts; } | LC_ALL=C sort -u
)
test "${#specs[@]}" -gt 0
printf '%s\n' "${specs[@]}" > "$report_dir/mysql-suites.txt"

# Cada suíte grava no mesmo banco e conta com o estado do seed: todas começam de um banco recém-migrado e semeado,
# num processo próprio, para que a ordem das suítes não mude o resultado. A primeira usa o banco preparado acima.
reset_test_database() {
  compose exec --no-TTY mysql sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root -e "DROP DATABASE \`$MYSQL_DATABASE\`; CREATE DATABASE \`$MYSQL_DATABASE\`"'
  npm run db:migrate --workspace @fokus/law-api >> "$report_dir/suite-migrations.log" 2>&1
  node apps/law-api/scripts/seed-synthetic-test.mjs >> "$report_dir/suite-seed.log" 2>&1
}

mkdir -p "$report_dir/mysql-results"
: > "$report_dir/mysql-tests.log"
test_status=0
for index in "${!specs[@]}"; do
  spec="${specs[$index]}"
  if [ "$index" -gt 0 ]; then reset_test_database; fi
  suite_status=0
  npm run test --workspace @fokus/law-api -- \
    --reporter=default --reporter=json --outputFile.json="$report_dir/mysql-results/$(basename "$spec" .ts).json" \
    "$spec" >> "$report_dir/mysql-tests.log" 2>&1 || suite_status=$?
  if [ "$suite_status" -ne 0 ]; then test_status=$suite_status; fi
done
cat "$report_dir/mysql-tests.log"
node scripts/test/check-law-mysql-results.mjs "$report_dir/mysql-results" "${specs[@]}" \
  | tee "$report_dir/mysql-summary.txt"
test "$test_status" -eq 0

compose exec --no-TTY mysql sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -N -B -u root "$MYSQL_DATABASE" -e "SELECT COUNT(*) FROM law_work_items"' > "$report_dir/expected-restore-work-item-count.txt"
expected_work_item_count="$(cat "$report_dir/expected-restore-work-item-count.txt")"
compose exec --no-TTY mysql sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --single-transaction "$MYSQL_DATABASE"' > "$report_dir/backup.sql"
compose exec --no-TTY mysql sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root -e "CREATE DATABASE fokus_law_restore"'
compose exec --no-TTY mysql sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root fokus_law_restore' < "$report_dir/backup.sql"
compose exec --no-TTY mysql sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -N -B -u root fokus_law_restore -e "SELECT COUNT(*) FROM law_work_items"' > "$report_dir/restore-work-item-count.txt"
if ! grep -qx "$expected_work_item_count" "$report_dir/restore-work-item-count.txt"; then
  printf 'The restored synthetic database has an unexpected work-item count.\n' >&2
  exit 1
fi
printf 'Backup restore verified with %s synthetic work items.\n' "$expected_work_item_count"
printf 'Status: passed; evidence captured before disposable database teardown\n' >> "$report_dir/manifest.txt"
result=0
