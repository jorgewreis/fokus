<?php

use App\Models\PlatformAdmin;
use App\Services\SubscriptionAccess;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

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
    // Painel interno: a mesma recusa serve para e-mail sem conta, senha errada e conta bloqueada; aqui se vê qual foi.
    $attempts = DB::table('platform_login_attempts')->where('created_at', '>=', now()->subHours(3))->orderByDesc('created_at')->limit(8)->get(['platform_admin_id', 'outcome', 'created_at']);
    echo 'Painel interno, recusas nas últimas 3 horas (até 8): '.$attempts->count()."\n";
    foreach ($attempts as $attempt) {
        $admin = $attempt->platform_admin_id ? DB::table('platform_admins')->where('id', $attempt->platform_admin_id)
            ->first(['status', 'locked_until', 'manual_blocked_at', 'deactivated_at', 'last_login_at']) : null;
        $reason = ['password_failed' => 'senha errada', 'account_locked' => 'conta indisponível', 'mfa_failed' => 'código do autenticador errado', 'origin_locked' => 'origem bloqueada'][$attempt->outcome] ?? 'outro motivo';
        echo '   '.$when($attempt->created_at).': '.($admin
            ? $reason.'; situação agora: '.match (true) {
                $admin->deactivated_at !== null, $admin->status !== 'ativo' => 'desativada ou não ativada',
                $admin->manual_blocked_at !== null => 'BLOQUEADA até alguém liberar',
                $admin->locked_until !== null && now()->lt(Carbon::parse($admin->locked_until)) => 'BLOQUEADA até '.$when($admin->locked_until),
                default => 'sem bloqueio',
            }.'; último acesso aceito em '.$when($admin->last_login_at)
            : 'NÃO há conta interna com esse e-mail em produção')."\n";
    }
    // Nova senha: se o link da conta interna foi usado e se a senha trocada foi, por engano, a da conta de cliente com o mesmo e-mail.
    foreach ($attempts->pluck('platform_admin_id')->filter()->unique()->values() as $position => $adminId) {
        $link = DB::table('platform_admin_invitations')->where('platform_admin_id', $adminId)->orderByDesc('created_at')->first(['accepted_at', 'expires_at', 'created_at']);
        echo 'Conta interna '.($position + 1).', link para nova senha: '.($link
            ? 'enviado em '.$when($link->created_at).'; '.($link->accepted_at ? 'USADO em '.$when($link->accepted_at) : 'NÃO usado, vale até '.$when($link->expires_at))
            : 'nenhum')."\n";
        // Prova de que o servidor grava e confere uma senha: feita em memória, com valor fictício, sem tocar no banco.
        $stored = (string) DB::table('platform_admins')->where('id', $adminId)->value('password');
        $info = password_get_info($stored);
        $sample = 'Prova#'.Str::random(20);
        echo '   senha gravada: formato '.$info['algoName'].' '.($info['options']['cost'] ?? '').', '.strlen($stored).' caracteres; gravar e conferir uma senha fictícia: '
            .(Hash::check($sample, (new PlatformAdmin)->forceFill(['password' => Hash::make($sample)])->getAttributes()['password']) ? 'funciona' : 'FALHA')
            .'; gatilhos na tabela: '.count(DB::select("SHOW TRIGGERS WHERE `Table` = 'platform_admins'"))."\n";
        foreach (DB::table('platform_audit_events')->where('entity_id', $adminId)->where('created_at', '>=', now()->subHours(3))->orderBy('created_at')->orderBy('id')->get(['action', 'created_at']) as $event) {
            echo '   '.Carbon::parse($event->created_at, config('app.timezone'))->setTimezone('America/Bahia')->format('H\hi\ms\s').': '.$event->action."\n";
        }
        $changed = DB::table('security_tokens as token')->join('users as customer', 'customer.id', '=', 'token.user_id')
            ->whereIn('customer.email', DB::table('platform_admins')->where('id', $adminId)->select('email'))
            ->whereIn('token.purpose', ['password_reset', 'password_creation'])->where('token.used_at', '>=', now()->subHours(3))->max('token.used_at');
        echo '   conta de cliente com o mesmo e-mail: '.($changed ? 'senha trocada em '.$when($changed) : 'sem troca de senha por link nas últimas 3 horas')."\n";
    }
    echo 'Último acesso aceito de qualquer conta: '.$when($events('customer.login_succeeded')->max('created_at'))."\n";
    // Sistemas a que chega a conta do último acesso aceito, pelas mesmas regras do login. Sem nomes de empresa.
    $last = $events('customer.login_succeeded')->orderByDesc('created_at')->first(['entity_id', 'created_at']);
    if ($last) {
        $links = DB::table('company_memberships as membership')->join('companies as company', 'company.id', '=', 'membership.company_id')
            ->where('membership.user_id', $last->entity_id)->whereNull('membership.deleted_at')->whereNull('company.deleted_at')
            ->orderBy('company.id')->get(['company.id', 'company.status', 'membership.status as link']);
        echo "Conta do último acesso aceito:\n";
        foreach ($links as $position => $company) {
            $products = DB::table('subscriptions as subscription')->join('products as product', 'product.id', '=', 'subscription.product_id')
                ->where('subscription.company_id', $company->id)->get(['product.code', 'subscription.status', 'subscription.id']);
            $usable = DB::table('subscriptions as subscription')->where('subscription.company_id', $company->id)
                ->where(fn ($query) => SubscriptionAccess::usable($query))->pluck('subscription.id')->all();
            echo '   empresa '.($position + 1).' ('.$company->status.', vínculo '.$company->link.'): '.($products
                ->map(fn ($item) => $item->code.' '.$item->status.(in_array($item->id, $usable, true) ? '' : ' (sem acesso)'))->implode(', ') ?: 'sem assinatura')."\n";
        }
    }
    foreach (['Fokus Law' => ['law', 'fokus-law'], 'Fokus Lead' => ['lead', 'fokus-lead']] as $name => $codes) {
        $clients = DB::table('subscriptions as subscription')->join('products as product', 'product.id', '=', 'subscription.product_id')
            ->join('companies as company', 'company.id', '=', 'subscription.company_id')->whereNull('company.deleted_at')->whereIn('product.code', $codes);
        $total = (clone $clients)->distinct()->count('company.id');
        $active = (clone $clients)->where('company.status', 'ativa')->where(fn ($query) => SubscriptionAccess::usable($query))->distinct()->count('company.id');
        echo $name.': '.$total.' empresa(s) com assinatura, '.$active." com acesso em uso\n";
    }
    // O que a lista de empresas da tela de login encontraria. Sem nomes: só o que decide como cada uma aparece.
    foreach (['Fokus Law' => ['law', 'fokus-law'], 'Fokus Lead' => ['lead', 'fokus-lead']] as $name => $codes) {
        $listed = DB::table('subscriptions as subscription')->join('products as product', 'product.id', '=', 'subscription.product_id')
            ->join('companies as company', 'company.id', '=', 'subscription.company_id')->whereNull('company.deleted_at')->where('company.status', 'ativa')
            ->whereIn('product.code', $codes)->where(fn ($query) => SubscriptionAccess::usable($query))->orderBy('company.id')
            ->get(['company.id', 'company.legal_name', 'company.document_type', 'subscription.public_name'])->unique('id')->values();
        foreach ($listed as $position => $company) {
            $people = DB::table('company_memberships')->where('company_id', $company->id)->where('status', 'ativo')->whereNull('deleted_at')->count();
            echo '   '.$name.' '.($position + 1).': documento '.$company->document_type.'; nome público '.($company->public_name ? 'sim' : 'não')
                .'; nome de vara judicial '.(preg_match('/\bvara\b/iu', $company->public_name.' '.$company->legal_name) ? 'sim' : 'não')
                .'; igual ao nome da Vara na tela '.(Str::slug((string) $company->public_name) === 'primeira-vara-crime-de-ilheus' ? 'sim' : 'não')
                .'; módulo de audiências '.(DB::table('subscription_items as item')->join('modules as module', 'module.id', '=', 'item.module_id')
                    ->join('subscriptions as owner', 'owner.id', '=', 'item.subscription_id')->where('owner.company_id', $company->id)->whereNull('item.deleted_at')
                    ->where(fn ($query) => $query->where('module.code', 'like', '%audien%')->orWhere('module.name', 'like', '%udiên%'))->exists() ? 'sim' : 'não')
                .'; ligada à conta do último acesso '.($last && DB::table('company_memberships')->where('company_id', $company->id)->where('user_id', $last->entity_id)
                    ->where('status', 'ativo')->whereNull('deleted_at')->exists() ? 'sim' : 'não').'; pessoas ativas '.$people."\n";
        }
    }
    $lawAddress = (string) config('services.fokus_oidc.redirect_uri');
    echo 'Endereço do módulo novo do Fokus Law configurado: '.($lawAddress !== '' ? 'sim' : 'não')."\n";
} finally {
    DB::rollBack();
}
echo "RESULTADO: fim\n";
