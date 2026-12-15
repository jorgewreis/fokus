<?php

namespace Tests\Isolated;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Models\User;
use App\Services\PrefixedUlid;
use App\Services\VoucherCodeGenerator;
use App\Services\VoucherManager;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;
use Throwable;

require_once __DIR__.'/CompanyIdempotencyMySqlLabGuard.php';

/**
 * Corridas reais de vouchers no MySQL do laboratório descartável (REI-798).
 *
 * Cada cenário abre uma transação no processo pai, faz a primeira operação e
 * só libera o processo filho depois que o MySQL mostra o filho esperando uma
 * trava (performance_schema.data_lock_waits). Assim a corrida é provada, não suposta.
 */
class VoucherConcurrencyMySqlLabTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->runDatabaseMigrations();
        $this->seed();
        Mail::fake();
        Config::set('services.mercado_pago.access_token', 'test-token');
        Config::set('services.mercado_pago.webhook_secret', 'test-secret');
        Config::set('services.mercado_pago.test_payer_email', 'test_user_1234567890@testuser.com');
    }

    /** Sem DatabaseMigrations: as migrações recusam reversão. */
    public function runDatabaseMigrations(): void
    {
        CompanyIdempotencyMySqlLabGuard::assertBeforeFresh();
        $this->artisan('migrate:fresh')->assertSuccessful();
    }

    public function test_two_companies_racing_for_one_batch_code_leave_exactly_one_reservation(): void
    {
        self::assertSame('mysql', DB::connection()->getDriverName());
        [$voucherId, $codes] = $this->activeBatch(1);
        [, $firstCompany] = $this->customerContext();
        [, $secondCompany] = $this->customerContext();
        $manager = app(VoucherManager::class);
        $product = DB::table('products')->where('code', 'law')->first();
        $forFirst = $manager->findEligible($codes[0], $product->id, $firstCompany, $this->moduleCodes(), 'law-advocacia');
        $forSecond = $manager->findEligible($codes[0], $product->id, $secondCompany, $this->moduleCodes(), 'law-advocacia');
        self::assertSame($forFirst->voucher_code_id, $forSecond->voucher_code_id);

        $child = $this->race(
            fn () => $manager->reserve($forFirst, $firstCompany, 'lab-race-first', ['voucher_id' => $voucherId, 'code' => $forFirst->code]),
            fn () => $manager->reserve($forSecond, $secondCompany, 'lab-race-second', ['voucher_id' => $voucherId, 'code' => $forSecond->code]),
        );

        self::assertSame(['status' => 422, 'message' => 'Voucher inválido ou indisponível.'], $child);
        $reservations = DB::table('voucher_redemption_reservations')->where('voucher_code_id', $forFirst->voucher_code_id)->get();
        self::assertCount(1, $reservations);
        self::assertSame($firstCompany, $reservations[0]->company_id);
        self::assertSame('pending', $reservations[0]->status);
    }

    public function test_one_company_racing_with_two_codes_of_one_batch_keeps_the_one_code_per_company_rule(): void
    {
        [$voucherId, $codes] = $this->activeBatch(2);
        [, $companyId] = $this->customerContext();
        $manager = app(VoucherManager::class);
        $product = DB::table('products')->where('code', 'law')->first();
        $first = $manager->findEligible($codes[0], $product->id, $companyId, $this->moduleCodes(), 'law-advocacia');
        $second = $manager->findEligible($codes[1], $product->id, $companyId, $this->moduleCodes(), 'law-advocacia');
        self::assertNotSame($first->voucher_code_id, $second->voucher_code_id);

        $child = $this->race(
            fn () => $manager->reserve($first, $companyId, 'lab-d3-first', ['voucher_id' => $voucherId, 'code' => $first->code]),
            fn () => $manager->reserve($second, $companyId, 'lab-d3-second', ['voucher_id' => $voucherId, 'code' => $second->code]),
        );

        self::assertSame(['status' => 422, 'message' => 'Voucher já atingiu o limite para esta empresa.'], $child);
        self::assertSame(1, DB::table('voucher_redemption_reservations')->where('voucher_id', $voucherId)->where('company_id', $companyId)->count());
        self::assertSame(0, DB::table('voucher_redemption_reservations')->where('voucher_code_id', $second->voucher_code_id)->count());
    }

    public function test_duplicate_confirmations_racing_on_one_subscription_redeem_the_code_once(): void
    {
        [$voucherId, $codes] = $this->activeBatch(1);
        [$user, $companyId] = $this->customerContext();
        $subscriptionId = $this->checkoutWithVoucher($user, $companyId, $codes[0]);
        $manager = app(VoucherManager::class);

        $child = $this->race(
            fn () => $manager->confirmForSubscription($subscriptionId),
            fn () => $manager->confirmForSubscription($subscriptionId),
        );

        self::assertSame(['status' => 0, 'message' => ''], $child);
        self::assertSame(1, DB::table('voucher_redemptions')->where('subscription_id', $subscriptionId)->count());
        self::assertSame(1, DB::table('voucher_codes')->where('voucher_id', $voucherId)->where('status', 'resgatado')->where('redeemed_company_id', $companyId)->count());
        self::assertSame('confirmed', DB::table('voucher_redemption_reservations')->where('subscription_id', $subscriptionId)->value('status'));
        self::assertSame(1, DB::table('platform_audit_events')->where('action', 'billing.voucher_redemption_confirmed')->count());
    }

    /**
     * Roda $first numa transação aberta do pai, solta o filho com $second e só
     * confirma a transação depois que o filho estiver preso numa trava.
     *
     * @return array{status: int, message: string} resultado do filho (0 = sem erro HTTP)
     */
    private function race(callable $first, callable $second): array
    {
        DB::disconnect(); // Nenhum PDO atravessa o fork.
        $pair = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
        if ($pair === false || ($pid = pcntl_fork()) === -1) {
            throw new RuntimeException('Unable to create race barrier.');
        }
        if ($pid === 0) {
            // O filho nunca volta ao PHPUnit: se voltasse, rodaria o resto da
            // suíte em paralelo com o pai, sobre o mesmo banco.
            $code = 3;
            try {
                fclose($pair[0]);
                stream_set_timeout($pair[1], 90);
                if (trim((string) fgets($pair[1])) !== 'go') {
                    $code = 2;
                } else {
                    $result = ['status' => 0, 'message' => ''];
                    try {
                        $second();
                    } catch (HttpException $exception) {
                        $result = ['status' => $exception->getStatusCode(), 'message' => $exception->getMessage()];
                    }
                    $code = @fwrite($pair[1], json_encode($result, JSON_THROW_ON_ERROR)."\n") === false ? 4 : 0;
                }
            } catch (Throwable $exception) {
                @fwrite($pair[1], json_encode(['status' => -1, 'message' => $exception::class.': '.$exception->getMessage()])."\n");
            } finally {
                exit($code);
            }
        }
        fclose($pair[1]);
        stream_set_timeout($pair[0], 90);
        $status = null;
        try {
            DB::beginTransaction();
            try {
                $first();
                fwrite($pair[0], "go\n");
                $this->waitForLockWait();
                DB::commit();
            } catch (Throwable $exception) {
                DB::rollBack();
                throw $exception;
            }
            $child = json_decode((string) fgets($pair[0]), true, 512, JSON_THROW_ON_ERROR);
        } finally {
            fclose($pair[0]);
            pcntl_waitpid($pid, $status);
        }
        self::assertTrue(pcntl_wifexited($status) && pcntl_wexitstatus($status) === 0, 'Processo concorrente falhou: '.json_encode($child));

        return $child;
    }

    /** Prova a disputa: outra transação precisa estar esperando uma trava desta. */
    private function waitForLockWait(): void
    {
        for ($attempt = 0; $attempt < 200; $attempt++) {
            // data_lock_waits mostra a espera de trava de linha mesmo quando o
            // innodb_trx ainda não lista a transação que espera (busca por chave
            // primária presa na fase "statistics").
            $waiting = (int) DB::selectOne('SELECT COUNT(*) AS waiting FROM performance_schema.data_lock_waits WHERE BLOCKING_THREAD_ID <> REQUESTING_THREAD_ID')->waiting;
            if ($waiting >= 1) {
                return;
            }
            usleep(50_000);
        }
        $transactions = DB::select('SELECT trx_mysql_thread_id AS thread, trx_state AS state, trx_query AS query FROM information_schema.innodb_trx');
        $threads = DB::select("SELECT id, state, info FROM information_schema.processlist WHERE command <> 'Sleep' AND id <> CONNECTION_ID()");
        $locks = DB::select('SELECT OBJECT_NAME AS object, INDEX_NAME AS index_name, LOCK_MODE AS mode, LOCK_STATUS AS status FROM performance_schema.data_locks');
        throw new RuntimeException('O processo concorrente não chegou a esperar a trava. Transações: '
            .json_encode($transactions).' Conexões ativas: '.json_encode($threads).' Travas: '.json_encode($locks));
    }

    /** @return array{0: string, 1: list<string>} */
    private function activeBatch(int $quantity): array
    {
        $admin = PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Fokus',
            'email' => 'laboratorio-'.PlatformAdmin::count().'@example.test',
            'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo',
            'platform_role_id' => PlatformRole::where('code', 'superadministrador')->value('id'),
            'email_verified_at' => now(),
        ]);
        $product = DB::table('products')->where('code', 'law')->first();
        $plan = DB::table('plans')->where('product_id', $product->id)->where('code', 'law-advocacia')->first();
        $voucherId = PrefixedUlid::make('VCH');
        DB::table('vouchers')->insert([
            'id' => $voucherId, 'code' => 'LOTELAB'.$quantity, 'code_mode' => 'batch', 'name' => 'LOTELAB',
            'discount_type' => 'commercial_credit', 'discount_value' => 500, 'product_id' => $product->id, 'plan_id' => $plan->id,
            'base_amount' => 64.70, 'benefit_duration' => 'm1', 'redemption_limit' => null, 'redemption_limit_per_company' => null,
            'starts_at' => now()->subDay(), 'ends_at' => now()->addMonth(), 'status' => 'ativa',
            'created_by_platform_admin_id' => $admin->id, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $result = app(VoucherCodeGenerator::class)->generate($voucherId, $quantity, 'FKS', $admin->id);
        DB::table('voucher_code_batches')->where('id', $result['batch']->id)->update(['status' => 'ativo', 'activated_at' => now()]);
        $codes = array_map(fn (string $line) => explode(',', $line)[1], array_slice(explode("\n", trim($result['csv'])), 1));

        return [$voucherId, $codes];
    }

    private function customerContext(): array
    {
        $sequence = User::count();
        $user = User::create([
            'id' => PrefixedUlid::make('USR'), 'name' => 'Cliente Laboratório', 'cpf' => '111444777'.str_pad((string) (35 + $sequence), 2, '0', STR_PAD_LEFT),
            'email' => 'cliente-lab-'.$sequence.'@example.test', 'password' => Hash::make('SenhaSegura!2026'),
            'status' => 'ativa', 'email_verified_at' => now(),
        ]);
        $companyId = PrefixedUlid::make('EMP');
        DB::table('companies')->insert([
            'id' => $companyId, 'document_type' => 'cnpj',
            'document_number' => '11222333000'.str_pad((string) (181 + DB::table('companies')->count()), 3, '0', STR_PAD_LEFT),
            'legal_name' => 'Empresa de Laboratório', 'status' => 'ativa', 'version' => 1,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('company_memberships')->insert([
            'id' => PrefixedUlid::make('MBR'), 'company_id' => $companyId, 'user_id' => $user->id,
            'role_id' => DB::table('roles')->where('code', 'admin')->value('id'), 'status' => 'ativo', 'version' => 1,
            'created_by' => $user->id, 'updated_by' => $user->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return [$user, $companyId];
    }

    private function moduleCodes(): array
    {
        return ['processos-advocacia', 'contatos-advocacia', 'tarefas-advocacia'];
    }

    private function checkoutWithVoucher(User $user, string $companyId, string $code): string
    {
        Http::preventStrayRequests();
        Http::fake([
            'https://api.mercadopago.com/preapproval' => Http::response(['id' => 'preapproval-lab', 'init_point' => 'https://mercadopago.test/checkout'], 201),
            'https://api.mercadopago.com/preapproval/preapproval-lab' => Http::response(['status' => 'authorized'], 200),
        ]);
        $response = $this->actingAs($user)->withSession(['active_company_id' => $companyId])->postJson('/api/subscriptions/checkout', [
            'product_code' => 'law',
            'items' => array_map(fn (string $module) => ['module_code' => $module, 'quantity' => 1], $this->moduleCodes()),
            'cycle' => 'monthly', 'selection_mode' => 'plan', 'plan_code' => 'law-advocacia', 'voucher_code' => $code,
        ])->assertCreated();

        return $response->json('subscription_id');
    }
}
