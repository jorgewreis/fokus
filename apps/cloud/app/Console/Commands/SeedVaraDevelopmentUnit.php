<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\LawAuthorizationService;
use App\Services\LawUnitProjection;
use App\Services\PrefixedUlid;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Prepara, somente no DEV, a empresa da Vara e o setor 1ª Vara Crime de Ilhéus no Cloud,
 * ligando-o à unidade 1vcrime-ilheus da organização tjba e lotando a conta administradora.
 * É idempotente: pode ser rodado novamente sem duplicar nada.
 */
class SeedVaraDevelopmentUnit extends Command
{
    protected $signature = 'fokus:dev:seed-vara {admin-email : E-mail da conta que administra a empresa da Vara no DEV}';

    protected $description = 'Cria no DEV a empresa e o setor da 1ª Vara Crime de Ilhéus e liga o setor ao Fokus Law (idempotente).';

    private const LEGAL_NAME = 'Tribunal de Justiça da Bahia - 1ª Vara Crime de Ilhéus';

    private const UNIT_NAME = '1ª Vara Crime de Ilhéus';

    private const LAW_ORGANIZATION = 'tjba';

    private const LAW_UNIT = '1vcrime-ilheus';

    private const LAW_MODULES = ['processos', 'contatos', 'expedicoes', 'tarefas', 'pessoas.reus'];

    public function handle(LawAuthorizationService $authorization, LawUnitProjection $projection): int
    {
        // O DEV roda com APP_ENV=production, então a trava usa o endereço público: só dev.* ou ambiente local.
        $host = (string) parse_url((string) config('app.url'), PHP_URL_HOST);
        if (! str_starts_with($host, 'dev.') && ! in_array($host, ['localhost', '127.0.0.1'], true)) {
            $this->error('Este comando só pode ser executado no DEV (APP_URL com host dev.*).');

            return self::FAILURE;
        }

        $admin = User::where('email', Str::lower((string) $this->argument('admin-email')))->first();
        if (! $admin) {
            $this->error('Conta administradora não encontrada no Cloud do DEV.');

            return self::FAILURE;
        }

        [$product, $module] = $this->lawCatalog();
        if (! $product || ! $module) {
            // O DEV roda com APP_ENV=production, e o seeder do catálogo recusa esse ambiente; a trava de host acima já garante o DEV.
            $original = app()->environment();
            app()->detectEnvironment(fn () => 'local');
            try {
                $this->call('db:seed', ['--class' => DatabaseSeeder::class, '--force' => true]);
            } finally {
                app()->detectEnvironment(fn () => $original);
            }
            [$product, $module] = $this->lawCatalog();
        }
        if (! $product || ! $module) {
            $this->error('Catálogo do Fokus Law não encontrado no DEV. O seeder do catálogo não o criou.');

            return self::FAILURE;
        }

        $adminMembershipId = null;
        DB::transaction(function () use ($admin, $product, $module, $authorization, &$adminMembershipId): void {
            $now = now();

            $companyId = DB::table('companies')->where('legal_name', self::LEGAL_NAME)->value('id');
            if (! $companyId) {
                $companyId = PrefixedUlid::make('COM');
                DB::table('companies')->insert([
                    'id' => $companyId, 'document_type' => 'cpf', 'document_number' => (string) $admin->cpf,
                    'legal_name' => self::LEGAL_NAME, 'status' => 'ativa', 'version' => 1,
                    'created_by' => $admin->id, 'updated_by' => $admin->id, 'created_at' => $now, 'updated_at' => $now,
                ]);
                $this->info('Empresa da Vara criada.');
            }

            $subscriptionId = DB::table('subscriptions')->where('company_id', $companyId)->where('product_id', $product->id)->value('id');
            if (! $subscriptionId) {
                $subscriptionId = PrefixedUlid::make('ASS');
                DB::table('subscriptions')->insert([
                    'id' => $subscriptionId, 'company_id' => $companyId, 'product_id' => $product->id,
                    'status' => 'ativa', 'open_company_product' => $companyId.'-'.$product->id, 'version' => 1,
                    'billing_cycle' => 'monthly', 'current_period_starts_at' => $now, 'current_period_ends_at' => $now->copy()->addYears(10),
                    'commercial_snapshot' => json_encode(['segment' => 'setor_publico']), 'created_by' => $admin->id,
                    'updated_by' => $admin->id, 'created_at' => $now, 'updated_at' => $now,
                ]);
                DB::table('subscription_items')->insert([
                    'id' => PrefixedUlid::make('ITM'), 'company_id' => $companyId, 'subscription_id' => $subscriptionId,
                    'module_id' => $module->id, 'name_snapshot' => $module->name, 'quantity' => 1,
                    'unit_price_snapshot' => $module->monthly_price, 'conditions_snapshot' => json_encode(['segment_code' => 'setor_publico']),
                    'version' => 1, 'created_by' => $admin->id, 'updated_by' => $admin->id, 'created_at' => $now, 'updated_at' => $now,
                ]);
            }

            // A assinatura do DEV precisa listar todos os módulos que o Law usa (a API recusa o módulo fora do plano).
            // Roda também em assinatura já existente, acrescentando só o que falta.
            $planModules = DB::table('modules')->where('product_id', $product->id)->whereIn('module_code', self::LAW_MODULES)
                ->where('status', 'ativo')->where('publication_state', 'publicado')->get();
            foreach ($planModules as $entry) {
                $has = DB::table('subscription_items')->where('subscription_id', $subscriptionId)
                    ->where('module_id', $entry->id)->whereNull('deleted_at')->exists();
                if (! $has) {
                    DB::table('subscription_items')->insert([
                        'id' => PrefixedUlid::make('ITM'), 'company_id' => $companyId, 'subscription_id' => $subscriptionId,
                        'module_id' => $entry->id, 'name_snapshot' => $entry->name, 'quantity' => 1,
                        'unit_price_snapshot' => $entry->monthly_price, 'conditions_snapshot' => json_encode(['segment_code' => 'setor_publico']),
                        'version' => 1, 'created_by' => $admin->id, 'updated_by' => $admin->id, 'created_at' => $now, 'updated_at' => $now,
                    ]);
                    $this->info("Módulo {$entry->module_code} acrescentado à assinatura.");
                }
            }

            $adminMembershipId = DB::table('company_memberships')->where('company_id', $companyId)->where('user_id', $admin->id)->value('id');
            if (! $adminMembershipId) {
                $adminMembershipId = PrefixedUlid::make('MEM');
                DB::table('company_memberships')->insert([
                    'id' => $adminMembershipId, 'company_id' => $companyId, 'user_id' => $admin->id,
                    'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'version' => 1,
                    'created_by' => $admin->id, 'updated_by' => $admin->id, 'created_at' => $now, 'updated_at' => $now,
                ]);
            }

            $unitId = DB::table('law_units')->where('company_id', $companyId)->where('name', self::UNIT_NAME)->value('id');
            if (! $unitId) {
                $unitId = PrefixedUlid::make('LUN');
                DB::table('law_units')->insert([
                    'id' => $unitId, 'company_id' => $companyId, 'name' => self::UNIT_NAME, 'status' => 'ativo',
                    'created_by' => $admin->id, 'created_at' => $now, 'updated_at' => $now,
                ]);
                $this->info('Setor criado.');
            }
            DB::table('law_units')->where('id', $unitId)->update([
                'law_organization_id' => self::LAW_ORGANIZATION, 'law_unit_id' => self::LAW_UNIT, 'updated_at' => $now,
            ]);

            $roles = $authorization->provisionUnitRoles($companyId, $unitId, $admin->id);
            DB::table('law_user_active_units')->updateOrInsert(
                ['user_id' => $admin->id, 'company_id' => $companyId],
                ['law_unit_id' => $unitId, 'created_at' => $now, 'updated_at' => $now],
            );
            if (! DB::table('law_unit_memberships')->where('company_membership_id', $adminMembershipId)->where('law_unit_id', $unitId)->exists()) {
                DB::table('law_unit_memberships')->insert([
                    'id' => PrefixedUlid::make('LUM'), 'company_id' => $companyId, 'law_unit_id' => $unitId,
                    'company_membership_id' => $adminMembershipId, 'law_access_role_id' => $roles['unit_admin'], 'status' => 'ativo',
                    'version' => 1, 'created_by' => $admin->id, 'updated_by' => $admin->id, 'created_at' => $now, 'updated_at' => $now,
                ]);
            }
        });

        $sent = app(LawUnitProjection::class)->forMembership((string) $adminMembershipId);
        $this->info("Setor 1ª Vara ligado ao Law. Lotações projetadas no Law nesta execução: {$sent}.");

        return self::SUCCESS;
    }

    private function lawCatalog(): array
    {
        $product = DB::table('products')->where('code', 'law')->first();
        $module = $product ? DB::table('modules')->where('product_id', $product->id)->where('module_code', 'contatos')
            ->where('status', 'ativo')->where('publication_state', 'publicado')->first() : null;

        return [$product, $module];
    }
}
