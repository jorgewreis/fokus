# Funções usadas pelos roteiros desta pasta. Carregar com `source`; não executar.

die() { echo "ERRO: $*" >&2; exit 1; }

# Contêineres em execução cujo MySQL ou MariaDB guarda o banco $1. Uma linha para cada: "<id> <processo no servidor>".
# Procura pelo conteúdo, e não pelo nome: o nome do contêiner muda quando o produto é publicado de novo.
containers_with_database() {
  local database="$1" own id pid space process program
  own="$(readlink /proc/self/ns/pid)"
  for id in $(docker ps -q --no-trunc); do
    pid="$(docker inspect -f '{{.State.Pid}}' "$id" 2>/dev/null)" || continue
    space="$(readlink "/proc/$pid/ns/pid" 2>/dev/null)" || continue
    [ "$space" != "$own" ] || continue
    for process in /proc/[0-9]*; do
      program="$(readlink "$process/exe" 2>/dev/null)" || continue
      case "${program##*/}" in mysqld|mariadbd|"mysqld (deleted)"|"mariadbd (deleted)") ;; *) continue ;; esac
      [ "$(readlink "$process/ns/pid" 2>/dev/null || true)" = "$space" ] || continue
      if [ -d "$process/cwd/$database" ]; then echo "$id ${process#/proc/}"; break; fi
    done
  done
}
