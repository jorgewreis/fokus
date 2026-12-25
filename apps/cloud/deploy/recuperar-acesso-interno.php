<?php

use App\Mail\FokusLawSystemMail;
use App\Models\PlatformAdmin;
use App\Services\PlatformAudit;
use App\Services\PlatformSecurity;
use App\Services\PrefixedUlid;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

// Superadministrador bloqueado por errar a senha, sem outro que o libere: tira o bloqueio e envia ao e-mail já cadastrado
// um link de uso único para criar outra senha. O autenticador continua exigido. Altera só essa conta e fica na auditoria.
// Não mostra nome, e-mail, identificador nem link: o registro do GitHub é público.
// Uso pelo GitHub: "Recover internal access", só pela develop e com a autorização de Jorge.
$root = realpath($argv[1] ?? '.');
require $root.'/vendor/autoload.php';
$app = require $root.'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$stop = function (string $why): never {
    echo 'PAROU: '.$why." Nada foi alterado.\n";
    exit(1);
};
$address = url('/backoffice/ativar');
if (! app()->environment('testing')) {
    if (! str_starts_with($address, 'https://')) {
        $stop('o endereço público do sistema não está configurado.');
    }
    if (in_array(config('mail.default'), ['log', 'array', null], true)) {
        $stop('o envio de e-mail não está configurado.');
    }
}

try {
    $problem = DB::transaction(function () use ($address): ?string {
        // Só o bloqueio automático por senha errada, recente. Quem foi bloqueado por outra pessoa continua bloqueado.
        $blocked = PlatformAdmin::where('status', 'ativo')->whereNull('deactivated_at')->whereNull('manual_blocked_by')
            ->where('blocked_reason', 'Cinco falhas de autenticação interna em 24 horas.')->where('manual_blocked_at', '>=', now()->subDay())
            ->whereNotNull('last_login_at')->whereNotNull('totp_enabled_at')
            ->whereHas('role', fn ($query) => $query->where('code', 'superadministrador'))->lockForUpdate()->get();
        if ($blocked->count() !== 1) {
            return $blocked->isEmpty() ? 'não há superadministrador bloqueado por senha errada nas últimas 24 horas.' : 'há mais de uma conta nessa situação.';
        }
        $admin = $blocked->first();
        $security = app(PlatformSecurity::class);
        $before = $security->maskedAdmin($admin);
        $token = Str::random(64);
        DB::table('platform_admin_invitations')->where('platform_admin_id', $admin->id)->whereNull('accepted_at')->where('expires_at', '>', now())
            ->update(['expires_at' => now(), 'updated_at' => now()]);
        DB::table('platform_admin_invitations')->insert(['id' => PrefixedUlid::make('PAI'), 'platform_admin_id' => $admin->id, 'invited_by_platform_admin_id' => $admin->id,
            'token_hash' => hash('sha256', $token), 'expires_at' => now()->addHour(), 'created_at' => now(), 'updated_at' => now()]);
        $admin->forceFill(['manual_blocked_at' => null, 'blocked_reason' => null, 'locked_until' => null, 'failed_login_count' => 0, 'failed_login_window_started_at' => null])->save();
        $security->revokeSessions($admin->id);
        app(PlatformAudit::class)->record(null, 'backoffice.admin_unblocked', 'platform_admin', $admin->id,
            reason: 'Recuperação de acesso pelo servidor: conta liberada e link para nova senha enviado ao e-mail cadastrado.',
            before: $before, after: $security->maskedAdmin($admin), channel: 'cli');
        // O envio fica por último, dentro da transação: se ele falhar, a conta volta ao estado anterior.
        Mail::to($admin->email)->send(new FokusLawSystemMail(
            subjectLine: 'Fokus Cloud: crie uma nova senha para o Backoffice',
            title: 'Nova senha do Backoffice',
            intro: 'Sua conta interna foi liberada. Crie uma nova senha pelo botão abaixo e entre com ela e com o código do seu aplicativo autenticador.',
            preheader: 'Link de uso único, válido por 1 hora.',
            actionLabel: 'Criar nova senha',
            actionUrl: $address.'?token='.$token,
            securityTitle: 'O link vale por 1 hora e só uma vez.',
            securityText: ' Se você não pediu a liberação, não use o link e avise a pessoa responsável.',
            details: [['label' => 'PRODUTO', 'value' => 'Fokus Cloud'], ['label' => 'ACESSO', 'value' => 'Backoffice']],
        ));

        return null;
    });
} catch (Throwable $error) {
    $stop('falha inesperada ('.class_basename($error).').');
}
if ($problem !== null) {
    $stop($problem);
}
echo "RESULTADO: conta liberada e link enviado ao e-mail cadastrado; vale por 1 hora.\n";
