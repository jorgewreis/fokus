<?php

/*
 * Massa sintética da suíte do backoffice com servidor real (REI-793).
 *
 * Uso, a partir de apps/cloud e depois de `php artisan migrate:fresh --seed --force`:
 *
 *     BACKOFFICE_REAL_CREDENTIALS=/tmp/backoffice-real/credenciais.json php tests/browser/real/fixture.php
 *
 * Cria três administradores internos com senha e segredo TOTP gerados agora
 * (dois superadministradores, "solicitante" e "aprovador", e um administrador
 * comercial), uma empresa com assinatura Law ativa e os pagamentos aprovados
 * cujos identificadores no provedor escolhem o comportamento do stub do
 * Mercado Pago (tools/mercado-pago-stub.mjs). As credenciais vão para o arquivo
 * indicado, fora do repositório; nada aqui é segredo de produção.
 *
 * Para o lote de códigos de voucher (REI-798), cria também duas empresas sem
 * assinatura, cada uma com uma administradora de senha gerada agora, que fazem
 * o checkout do cliente com os códigos do lote.
 */

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\PrefixedUlid;
use App\Support\Totp;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

$appRoot = dirname(__DIR__, 3);
require $appRoot.'/vendor/autoload.php';
$app = require $appRoot.'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

function recusar(string $motivo): never
{
    fwrite(STDERR, "Fixture recusada: {$motivo}\n");
    exit(2);
}

$connection = config('database.default');
$database = (string) config("database.connections.{$connection}.database");
$host = (string) config("database.connections.{$connection}.host");
if (app()->environment('production') || config('app.env') === 'production') {
    recusar('APP_ENV=production.');
}
if (config("database.connections.{$connection}.driver") !== 'mysql') {
    recusar('a suíte exige o MySQL descartável.');
}
if (preg_match('/^fokus_backoffice_real(_[a-z0-9]+)?$/D', $database) !== 1) {
    recusar('DB_DATABASE precisa ser fokus_backoffice_real ou fokus_backoffice_real_<sufixo>.');
}
if ($host !== '127.0.0.1') {
    recusar('DB_HOST precisa ser 127.0.0.1.');
}
if (DB::table('platform_admins')->exists() || DB::table('companies')->exists()) {
    recusar('o banco não está recém-migrado; rode php artisan migrate:fresh --seed --force antes.');
}

$output = (string) getenv('BACKOFFICE_REAL_CREDENTIALS');
if ($output === '' || ! str_ends_with($output, '.json')) {
    recusar('defina BACKOFFICE_REAL_CREDENTIALS com o caminho de um arquivo .json em diretório temporário.');
}
$outputDirectory = dirname($output);
if (! is_dir($outputDirectory) && ! mkdir($outputDirectory, 0700, true) && ! is_dir($outputDirectory)) {
    recusar('não foi possível criar o diretório das credenciais.');
}
$resolvedDirectory = realpath($outputDirectory);
$forbidden = [realpath($appRoot)];
for ($candidate = realpath($appRoot); $candidate && $candidate !== dirname($candidate); $candidate = dirname($candidate)) {
    if (file_exists($candidate.'/.git')) {
        $forbidden[] = $candidate;
    }
}
foreach (array_filter($forbidden) as $root) {
    if ($resolvedDirectory === $root || str_starts_with($resolvedDirectory.DIRECTORY_SEPARATOR, $root.DIRECTORY_SEPARATOR)) {
        recusar('o arquivo de credenciais não pode ficar dentro do repositório.');
    }
}

$admins = [];
foreach (['requester' => ['superadministrador', 'Solicitante Sintético'], 'approver' => ['superadministrador', 'Aprovador Sintético'], 'commercial' => ['administrador_comercial', 'Comercial Sintético']] as $key => [$role, $name]) {
    $password = 'Real-'.bin2hex(random_bytes(12)).'!9';
    $secret = Totp::generateSecret();
    $admin = PlatformAdmin::create([
        'id' => PrefixedUlid::make('PAD'),
        'name' => $name,
        'email' => $key.'@backoffice-real.example.test',
        'password' => Hash::make($password),
        'status' => 'ativo',
        'platform_role_id' => PlatformRole::where('code', $role)->value('id'),
        'email_verified_at' => now(),
    ]);
    // Igual ao primeiro login concluído: segredo cifrado e autenticador ativo.
    $admin->forceFill(['totp_secret' => Crypt::encryptString($secret), 'totp_enabled_at' => now()])->save();
    $admins[$key] = ['id' => $admin->id, 'name' => $name, 'email' => $admin->email, 'password' => $password, 'totp_secret' => $secret, 'role' => $role];
}

$product = DB::table('products')->where('code', 'law')->first();
$plan = $product ? DB::table('plans')->where('product_id', $product->id)->where('code', 'law-advocacia')->first() : null;
$modules = $product ? DB::table('modules')->where('product_id', $product->id)->whereIn('code', ['processos-advocacia', 'contatos-advocacia', 'tarefas-advocacia'])->orderBy('display_order')->get() : collect();
if (! $product || ! $plan || $modules->count() !== 3) {
    recusar('o catálogo semeado não tem o plano law-advocacia completo.');
}

$user = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Administradora Real', 'cpf' => '52998224725', 'email' => 'cliente@backoffice-real.example.test', 'password' => Hash::make(bin2hex(random_bytes(16))), 'status' => 'ativa', 'email_verified_at' => now()]);
$companyId = PrefixedUlid::make('COM');
DB::table('companies')->insert(['id' => $companyId, 'document_type' => 'cnpj', 'document_number' => '12345678000100', 'legal_name' => 'Empresa Real Homologação', 'status' => 'ativa', 'version' => 1, 'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now()]);
DB::table('company_memberships')->insert(['id' => PrefixedUlid::make('MBS'), 'company_id' => $companyId, 'user_id' => $user->id, 'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'active_admin_company_id' => $companyId, 'version' => 1, 'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now()]);

$subscriptionId = PrefixedUlid::make('ASS');
$startsAt = now()->subDays(5);
$endsAt = now()->addDays(25);
$items = $modules->map(fn (object $module): array => [
    'module_id' => $module->id, 'name' => $module->name, 'quantity' => 1, 'unit_price' => (float) $module->monthly_price,
    'conditions' => ['plan_code' => 'law-advocacia', 'catalog_module_code' => $module->code],
])->all();
$amount = round(array_sum(array_column($items, 'unit_price')), 2);
$snapshot = ['plan_id' => $plan->id, 'plan_code' => 'law-advocacia', 'plan_name' => 'Advocacia', 'billing_cycle' => 'monthly', 'monthly_amount' => $amount, 'amount' => $amount, 'current_period_starts_at' => $startsAt->toISOString(), 'current_period_ends_at' => $endsAt->toISOString(), 'status' => 'ativa', 'items' => $items];
DB::table('subscriptions')->insert(['id' => $subscriptionId, 'company_id' => $companyId, 'product_id' => $product->id, 'status' => 'ativa', 'open_company_product' => $companyId.'-'.$product->id, 'version' => 1, 'billing_cycle' => 'monthly', 'current_period_starts_at' => $startsAt, 'current_period_ends_at' => $endsAt, 'provider_subscription_id' => 'pre-backoffice-real', 'commercial_snapshot' => json_encode($snapshot), 'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now()]);
foreach ($items as $item) {
    DB::table('subscription_items')->insert(['id' => PrefixedUlid::make('ITM'), 'company_id' => $companyId, 'subscription_id' => $subscriptionId, 'module_id' => $item['module_id'], 'name_snapshot' => $item['name'], 'quantity' => 1, 'unit_price_snapshot' => $item['unit_price'], 'conditions_snapshot' => json_encode($item['conditions']), 'version' => 1, 'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now()]);
}

// Um pagamento aprovado por cenário. O identificador no provedor escolhe a
// resposta do stub; os que não têm comportamento no stub nunca são executados.
$payments = [];
foreach (['ok', 'pending', 'timeout', 'double', 'selfcheck', 'keyboard', 'history'] as $index => $scenario) {
    $paymentId = PrefixedUlid::make('PAG');
    DB::table('payments')->insert(['id' => $paymentId, 'company_id' => $companyId, 'subscription_id' => $subscriptionId, 'provider' => 'mercado_pago', 'provider_payment_id' => 'pay-real-'.$scenario, 'status' => 'aprovado', 'amount' => $amount, 'currency' => 'BRL', 'provider_subscription_id' => 'pre-backoffice-real', 'version' => 1, 'created_at' => now()->subMinutes(10 + $index), 'updated_at' => now()->subMinutes(10 + $index)]);
    $payments[$scenario] = ['id' => $paymentId, 'provider_payment_id' => 'pay-real-'.$scenario, 'amount' => $amount];
}

// Histórico recusado em quantidade suficiente para a lista de reembolsos ter
// duas páginas (15 por página). Recusados não consomem saldo do pagamento.
for ($index = 1; $index <= 16; $index++) {
    $when = now()->subDays(30 + $index);
    DB::table('refund_requests')->insert(['id' => PrefixedUlid::make('RFD'), 'company_id' => $companyId, 'subscription_id' => $subscriptionId, 'payment_id' => $payments['history']['id'], 'requested_by_platform_admin_id' => $admins['requester']['id'], 'approved_by_platform_admin_id' => $admins['approver']['id'], 'reason' => 'Histórico sintético recusado '.$index.'.', 'allowed_case' => 'erro_tecnico', 'amount' => $index, 'status' => 'recusado', 'requested_at' => $when, 'refused_at' => $when, 'created_at' => $when, 'updated_at' => $when]);
}

// Clientes do lote de vouchers: empresas sem assinatura, administradora com e-mail confirmado.
$adminRoleId = DB::table('roles')->where('code', 'admin')->value('id');
$customers = [];
foreach (['b' => ['11144477735', '12345678000281', 'Empresa Lote B'], 'c' => ['39053344705', '12345678000362', 'Empresa Lote C']] as $key => [$cpf, $cnpj, $legalName]) {
    $password = 'Cliente-'.bin2hex(random_bytes(12)).'!9';
    $customer = User::create(['id' => PrefixedUlid::make('USR'), 'name' => 'Administradora '.$legalName, 'cpf' => $cpf, 'email' => 'cliente-'.$key.'@backoffice-real.example.test', 'password' => Hash::make($password), 'status' => 'ativa', 'email_verified_at' => now()]);
    $customerCompanyId = PrefixedUlid::make('COM');
    DB::table('companies')->insert(['id' => $customerCompanyId, 'document_type' => 'cnpj', 'document_number' => $cnpj, 'legal_name' => $legalName, 'status' => 'ativa', 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
    DB::table('company_memberships')->insert(['id' => PrefixedUlid::make('MBS'), 'company_id' => $customerCompanyId, 'user_id' => $customer->id, 'role_id' => $adminRoleId, 'status' => 'ativo', 'active_admin_company_id' => $customerCompanyId, 'version' => 1, 'created_by' => $customer->id, 'updated_by' => $customer->id, 'created_at' => now(), 'updated_at' => now()]);
    $customers[$key] = ['user_id' => $customer->id, 'cpf' => $cpf, 'password' => $password, 'company_id' => $customerCompanyId, 'legal_name' => $legalName];
}

$credentials = [
    'admins' => $admins,
    'company' => ['id' => $companyId, 'legal_name' => 'Empresa Real Homologação'],
    'subscription' => ['id' => $subscriptionId, 'amount' => $amount, 'current_period_ends_at' => $endsAt->toISOString()],
    'payments' => $payments,
    'customers' => $customers,
];
file_put_contents($output, json_encode($credentials, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n");
chmod($output, 0600);
fwrite(STDOUT, 'Fixture criada: 3 administradores, 1 assinatura, '.count($payments)." pagamentos.\n");
fwrite(STDOUT, 'Clientes do lote de vouchers: '.count($customers)." empresas sem assinatura.\n");
