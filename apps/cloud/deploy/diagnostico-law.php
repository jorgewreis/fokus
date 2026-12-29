<?php

use App\Http\Middleware\VerifyLawServiceSignature;
use App\Models\PlatformAdmin;
use App\Services\LawUnitConsultations;
use App\Services\LawUnitDirectory;
use App\Services\LawUnitSummaryProjection;
use App\Services\SubscriptionAccess;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

// O que falta para o Cloud Admin conversar com o Fokus Law: vincular unidade, "Abrir no Law" e faixa de avisos.
// Lê o banco do Cloud numa transação somente leitura e faz ao Law só consultas. A lista de unidades é a mesma que a tela
// "Ligar ao Law" pede; o Law guarda dela apenas o identificador de uso único do pedido. Os outros endereços internos recebem
// um pedido sem assinatura, que o Law recusa antes de gravar: a recusa prova que o endereço existe.
// Não mostra nome, e-mail, identificador, endereço interno nem senha: o registro do GitHub é público.
// Uso pelo GitHub: "Read-only production server diagnostics", escopo law.
$root = realpath($argv[1] ?? '.');
require $root.'/vendor/autoload.php';
$app = require $root.'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$when = fn ($value): string => $value ? Carbon::parse($value, config('app.timezone'))->setTimezone('America/Bahia')->format('d/m H:i') : 'nunca';
$yes = fn (bool $value): string => $value ? 'sim' : 'NÃO';
$status = function (string $method, string $url, array $body = []): string {
    try {
        $request = Http::timeout(8)->withoutRedirecting()->acceptJson();

        return (string) ($method === 'POST' ? $request->post($url, $body) : $request->get($url))->status();
    } catch (Throwable) {
        return 'sem resposta';
    }
};
DB::statement('SET SESSION TRANSACTION READ ONLY');
DB::beginTransaction();
try {
    echo "=== Ligação do Cloud com o Fokus Law (só leitura) ===\n";
    $law = config('services.law_api');
    $oidc = config('services.fokus_oidc');
    $callback = parse_url((string) $oidc['redirect_uri']);
    $origin = isset($callback['scheme'], $callback['host']) ? $callback['scheme'].'://'.$callback['host'].(isset($callback['port']) ? ':'.$callback['port'] : '') : null;
    echo "Configuração do Cloud:\n";
    echo '   endereço interno do Law: '.$yes(! empty($law['url'])).'; senha dos envios: '.$yes(strlen((string) $law['projection_secret']) >= 32)
        .'; senha dos convites: '.$yes(strlen((string) $law['service_secret']) >= 32)
        .'; emissor igual ao do login: '.$yes(! empty($law['issuer']) && $law['issuer'] === $oidc['issuer'])."\n";
    echo '   endereço do Law para o login: '.($origin === null ? 'NÃO' : 'sim').'; página com a chave do login: '.$status('GET', rtrim((string) $oidc['issuer'], '/').'/api/oauth/jwks.json')." (esperado 200)\n";

    echo "Resposta do Law:\n";
    if (! empty($law['url'])) {
        $internal = rtrim((string) $law['url'], '/');
        echo '   API e banco: '.$status('GET', $internal.'/health/ready')." (esperado 200)\n";
        foreach (['envio de avisos' => '/internal/platform-notices', 'envio de plano e módulos' => '/internal/unit-summaries', 'envio de pessoas' => '/internal/unit-projections'] as $label => $path) {
            echo '   '.$label.', pedido sem assinatura: '.$status('POST', $internal.$path, ['issuer' => 'diagnostico'])." (esperado 401; 404 é endereço desligado)\n";
        }
    }
    // Canal contrário, usado pelo Law em "Editar unidade" e nos convites. O pedido assinado leva uma unidade que não existe:
    // o Cloud confere a assinatura e responde 404 sem gravar nada além do identificador de uso único.
    echo "Pedidos do Law ao Cloud, feitos deste servidor:\n";
    $channel = function (bool $signed, string $path = '/api/internal/law/units/profile', array $fields = ['city' => 'x']) use ($oidc, $law): string {
        $body = (string) json_encode(['actor_subject' => 'diagnostico', 'organization_id' => 'diagnostico-inexistente', 'unit_id' => 'diagnostico-inexistente', ...$fields]);
        $timestamp = (string) (int) round(microtime(true) * 1000);
        $nonce = bin2hex(random_bytes(12));
        $signature = VerifyLawServiceSignature::signature($signed ? (string) $law['service_secret'] : 'sem-senha', $timestamp, $nonce, 'POST', $path, $body);
        $start = microtime(true);
        try {
            $response = Http::timeout(8)->withoutRedirecting()->acceptJson()
                ->withHeaders(['x-fokus-timestamp' => $timestamp, 'x-fokus-nonce' => $nonce, 'x-fokus-signature' => $signature])
                ->withBody($body, 'application/json')->post(rtrim((string) $oidc['issuer'], '/').$path);

            return $response->status().($response->header('cf-mitigated') !== '' ? ', barrado pelo Cloudflare' : '')
                .(is_string($response->json('message')) ? '' : ', resposta que não veio do sistema').sprintf(', %.1f s', microtime(true) - $start);
        } catch (Throwable $error) {
            return 'sem resposta ('.class_basename($error).sprintf('), %.1f s', microtime(true) - $start);
        }
    };
    echo '   com a senha do Cloud: '.$channel(true)." (esperado 404)\n";
    echo '   com senha errada: '.$channel(false)." (esperado 401)\n";
    echo '   lista de sugestões: '.$channel(true, '/api/internal/law/suggestions/list', ['view' => 'todas'])." (esperado 404; 419 é rota fora das exceções de CSRF)\n";
    // Só a resposta dos serviços públicos do CNJ, sem número de processo. O DataJud sem chave responde 401 quando está no ar.
    echo "Serviços do CNJ, vistos deste servidor:\n";
    echo '   DataJud, pedido sem chave: '.$status('GET', rtrim((string) config('services.datajud.base_url'), '/').'/api_publica_tjba/_search')." (401 ou 403: está no ar)\n";
    echo '   DJEN: '.$status('GET', rtrim((string) config('services.djen.base_url'), '/').'/comunicacao?itensPorPagina=5&siglaTribunal=TJBA&dataDisponibilizacaoInicio='.now()->subDays(10)->format('Y-m-d').'&dataDisponibilizacaoFim='.now()->subDays(9)->format('Y-m-d'))." (esperado 200)\n";
    $linked = DB::table('law_units')->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')->get(['law_organization_id', 'law_unit_id'])
        ->map(fn (object $unit): string => $unit->law_organization_id.'/'.$unit->law_unit_id)->all();
    $queues = $linked === [] ? null : app(LawUnitConsultations::class)->forUnits(array_slice($linked, 0, LawUnitConsultations::MAX_UNITS));
    echo '   rotina de consultas ativa no Law: '.($queues === null ? 'nenhuma unidade para perguntar' : (is_bool($queues['worker_enabled']) ? $yes($queues['worker_enabled']) : 'sem resposta').'; esperando: '
        .array_sum(array_column($queues['units'], 'waiting')).'; com falha: '.array_sum(array_column($queues['units'], 'failed')))."\n";
    // Busca vazia, com número que não existe: só diz se o CNJ aceita a chave. A chave nunca aparece aqui.
    $probe = static function (string $key): string {
        try {
            return (string) Http::connectTimeout(5)->timeout(40)->acceptJson()->withHeaders(['Authorization' => 'APIKey '.$key])
                ->post(rtrim((string) config('services.datajud.base_url'), '/').'/api_publica_tjba/_search', ['size' => 0, 'query' => ['match' => ['numeroProcesso' => str_repeat('0', 20)]]])->status();
        } catch (Throwable) {
            return 'sem resposta';
        }
    };
    $configured = trim((string) config('services.datajud.api_key'));
    echo '   chave do DataJud gravada no Cloud: '.($configured === '' ? 'não' : 'sim; busca vazia com ela: '.$probe($configured))."\n";
    try {
        $page = Http::connectTimeout(5)->timeout(20)->get('https://datajud-wiki.cnj.jus.br/api-publica/acesso/');
        $published = preg_match('~Authorization:\s*APIKey\s*(?:<[^>]*>\s*)*([A-Za-z0-9+/_-]{20,200}={0,2})\s*<~', $page->body(), $match) === 1 ? $match[1] : null;
        $began = microtime(true);
        echo '   página do CNJ com a chave vigente: '.$page->status().'; chave encontrada: '.$yes($published !== null)
            .($published === null ? '' : '; igual à gravada: '.$yes($published === $configured).'; busca vazia com ela: '.$probe($published).' (esperado 200), em '.round(microtime(true) - $began, 1).' s')."\n";
    } catch (Throwable) {
        echo "   página do CNJ com a chave vigente: sem resposta\n";
    }
    if ($origin !== null) {
        echo '   página pública de entrada do suporte: '.$status('GET', $origin.'/auth/support')." (esperado 200)\n";
    }
    ['state' => $state, 'units' => $units] = app(LawUnitDirectory::class)->all();
    $taken = DB::table('law_units')->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')->get(['law_organization_id', 'law_unit_id'])
        ->map(fn (object $unit): string => $unit->law_organization_id.'/'.$unit->law_unit_id)->all();
    echo '   lista de unidades: '.$state.'; unidades ativas no Law: '.count($units).'; já ligadas ao Cloud: '.count(array_intersect(array_column($units, 'id'), $taken))
        .'; pessoas com acesso a elas: '.array_sum(array_column($units, 'people'))."\n";

    // Ligar uma unidade leva o login da empresa para o Law novo (AuthController::allUseNewLaw).
    echo "Empresas com assinatura do Law em uso:\n";
    $companies = DB::table('subscriptions as subscription')->join('products as product', 'product.id', '=', 'subscription.product_id')
        ->join('companies as company', 'company.id', '=', 'subscription.company_id')->whereNull('company.deleted_at')->where('company.status', 'ativa')
        ->whereIn('product.code', ['law', 'fokus-law'])->where(fn ($query) => SubscriptionAccess::usable($query))->distinct()->orderBy('company.id')->pluck('company.id');
    foreach ($companies as $position => $company) {
        $own = DB::table('law_units')->where('company_id', $company)->get(['id', 'status', 'law_unit_id']);
        $people = DB::table('law_unit_memberships')->whereIn('law_unit_id', $own->pluck('id'))->distinct()->count('company_membership_id');
        echo '   empresa '.($position + 1).': '.$own->count().' unidade(s), '.$own->where('status', 'ativo')->count().' ativa(s), '
            .$own->whereNotNull('law_unit_id')->count().' ligada(s) ao Law; '.$people." pessoa(s) com lotação\n";
    }
    echo $companies->isEmpty() ? "   nenhuma\n" : '';

    // "Abrir no Law" exige a permissão de suporte e uma conta de cliente vinculada, com segundo fator (ADR-0003).
    echo "Administradores internos ativos:\n";
    foreach (PlatformAdmin::query()->where('status', 'ativo')->whereNull('deactivated_at')->orderBy('id')->get() as $position => $admin) {
        $account = DB::table('users')->where('platform_admin_id', $admin->id)->first(['status', 'oidc_totp_enabled_at']);
        echo '   administrador '.($position + 1).': permissão de suporte no Law: '.$yes($admin->hasPermission('platform.law_support')).'; conta de suporte vinculada: '
            .($account ? 'sim ('.$account->status.', segundo fator: '.$yes($account->oidc_totp_enabled_at !== null).')' : 'NÃO')."\n";
    }
    echo 'Chamados abertos: '.DB::table('support_tickets')->where('status', 'aberto')->count()."\n";

    $notices = DB::table('law_notices');
    echo 'Avisos para o Law: '.(clone $notices)->count().' publicado(s), '.(clone $notices)->whereNull('delivered_at')->count()." sem entrega\n";
    foreach (['resumo' => 'plano e módulos', 'lotacao' => 'pessoas'] as $kind => $label) {
        $sent = fn (string $result) => DB::table('law_unit_deliveries')->where('kind', $kind)->where('status', $result)->max('attempted_at');
        echo 'Envio de '.$label.': último aceito '.$when($sent('aceito')).'; última falha '.$when($sent('falhou'))."\n";
    }
    // Por que o Law recusou: o código da última resposta e os campos do resumo que o contrato dele (unit-summary.ts) não aceita.
    foreach (DB::table('law_units')->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')->orderBy('id')->get() as $position => $unit) {
        $last = DB::table('law_unit_deliveries')->where('law_unit_id', $unit->id)->where('kind', 'resumo')->orderByDesc('id')->first(['status', 'reason', 'http_status']);
        $first = DB::table('law_unit_deliveries')->where('law_unit_id', $unit->id)->where('kind', 'resumo')->min('attempted_at');
        echo 'Unidade ligada '.($position + 1).': vinculada pela tela em '.$when(DB::table('platform_audit_events')->where('action', 'backoffice.law_unit_linked')->where('entity_id', $unit->id)->max('created_at'))
            .'; primeiro envio '.$when($first).'; último: '.($last ? $last->status.', '.($last->reason ?? 'sem motivo').', resposta '.($last->http_status ?? 'nenhuma') : 'nenhum')."\n";
        $contract = app(LawUnitSummaryProjection::class)->subscription((string) $unit->company_id);
        $checks = [
            'nome vazio ou longo' => trim((string) $unit->name) === '' || mb_strlen($unit->name) > 160,
            'logotipo fora de https' => $unit->logo_url && ! str_starts_with($unit->logo_url, 'https://'),
            'código do órgão não numérico' => $unit->cnj_organ_code && ! preg_match('/^\d{1,16}$/', $unit->cnj_organ_code),
            'e-mail institucional inválido' => $unit->institutional_email && ! preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/', $unit->institutional_email),
            'planos por módulo em lista vazia, e não em objeto' => str_starts_with((string) json_encode($contract['offers']), '['),
            'módulo com código fora do padrão' => collect($contract['modules'])->contains(fn (array $module): bool => ! preg_match('/^[A-Za-z0-9._-]{1,80}$/', $module['code'])),
        ];
        echo '   situação do contrato: '.$contract['status'].'; módulos: '.count($contract['modules']).'; módulos com plano à venda: '.count($contract['offers'])
            .'; campos que o Law recusaria: '.(implode(', ', array_keys(array_filter($checks))) ?: 'nenhum')."\n";
        // Contrato como está gravado, para comparar com o que o resumo encontrou.
        foreach (DB::table('subscriptions as subscription')->join('products as product', 'product.id', '=', 'subscription.product_id')->where('subscription.company_id', $unit->company_id)
            ->whereIn('product.code', ['law', 'fokus-law'])->orderBy('subscription.created_at')->get(['subscription.id', 'subscription.status', 'subscription.deleted_at', 'product.code']) as $stored) {
            $modules = DB::table('subscription_items as item')->join('modules as module', 'module.id', '=', 'item.module_id')->where('item.subscription_id', $stored->id)
                ->whereNull('item.deleted_at')->distinct()->orderBy('module.module_code')->pluck('module.module_code');
            echo '   assinatura gravada: produto '.$stored->code.', '.$stored->status.($stored->deleted_at ? ', excluída' : '').'; módulos: '.($modules->implode(', ') ?: 'nenhum')."\n";
        }
    }
    foreach (['law:project-unit-summaries' => 'Rotina de plano e módulos', 'law:send-notices' => 'Rotina dos avisos'] as $code => $label) {
        $signal = DB::table('platform_health_signals')->where('code', $code)->first(['last_success_at', 'last_failure_at']);
        echo $label.': último êxito '.$when($signal?->last_success_at).'; última falha '.$when($signal?->last_failure_at)."\n";
    }
} finally {
    DB::rollBack();
}
