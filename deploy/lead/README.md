# Fokus Lead no servidor

O banco do Fokus Lead roda em contêiner, fora do MySQL do CloudPanel. Por isso, a cópia automática do painel não o alcança (REI-751).

`preparar.sh`, como root, liga a cópia diária, faz a primeira na hora e mostra a conferência de todas as cópias do servidor:

```
bash fokus/deploy/lead/preparar.sh
```

- A cópia roda por volta das 02:50 de Salvador, pelo `fokus-lead-backup.timer`, e guarda 7 dias em `/var/backups/fokus-lead`.
- O contêiner é achado pelo banco que guarda, e não pelo nome. A senha é usada só dentro dele: os roteiros não a leem nem mostram.
- A cópia nova só vale se chegar inteira ao fim. As antigas só são apagadas depois disso.
- `preparar.sh` também roda `limpar-ensaio-rei105.sh`, que remove o MySQL esquecido do ensaio REI-105. Ele guarda uma cópia antes e não mexe se houver sinal de uso. Depois da limpeza, pode sair do repositório.

As cópias ficam no próprio servidor. O envio para fora ainda não existe para o Fokus Lead.
