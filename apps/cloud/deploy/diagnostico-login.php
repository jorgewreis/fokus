<?php

use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

// Por que o login do Fokus Cloud recusa: só lê o banco, dentro de uma transação somente leitura.
// Não mostra nome, CPF, e-mail, identificador nem senha: o registro do GitHub é público.
// Uso pelo GitHub: "Read-only production server diagnostics", escopo login.
$root = realpath($argv[1] ?? '.');
require $root.'/vendor/autoload.php';
$app = require $root.'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$when = fn ($value): string => $value ? Carbon::parse($value, config('app.timezone'))->setTimezone('America/Bahia')->format('d/m H:i') : 'nunca';
DB::statement('SET SESSION TRANSACTION READ ONLY');
DB::beginTransaction();
try {
    $events = fn (string $action) => DB::table('platform_audit_events')->where('action', $action);
    $recent = $events('customer.login_failed')->where('created_at', '>=', now()->subHours(3))->orderByDesc('created_at')->limit(8)->get(['entity_id', 'created_at']);
    echo "=== Login do Fokus Cloud em produção (só leitura) ===\n";
    echo 'Recusas nas últimas 3 horas (até 8): '.$recent->count()."\n";
    foreach ($recent as $event) {
        $user = $event->entity_id ? DB::table('users')->where('id', $event->entity_id)->first(['password', 'status', 'locked_until']) : null;
        $format = $user && $user->password ? password_get_info($user->password)['algoName'] : 'sem senha';
        echo '   '.$when($event->created_at).': '.($user
            ? 'conta existe; situação '.$user->status.'; '.($user->locked_until && now()->lt(Carbon::parse($user->locked_until)) ? 'BLOQUEADA até '.$when($user->locked_until) : 'sem bloqueio').'; formato da senha '.$format
                .'; último acesso aceito em '.$when($events('customer.login_succeeded')->where('entity_id', $event->entity_id)->max('created_at'))
            : 'NÃO há conta com esse CPF em produção')."\n";
    }
    echo 'Último acesso aceito de qualquer conta: '.$when($events('customer.login_succeeded')->max('created_at'))."\n";
} finally {
    DB::rollBack();
}
echo "RESULTADO: fim\n";
