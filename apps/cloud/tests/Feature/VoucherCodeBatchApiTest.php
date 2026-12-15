<?php

namespace Tests\Feature;

use App\Models\PlatformAdmin;
use App\Models\PlatformRole;
use App\Services\PrefixedUlid;
use App\Services\VoucherManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

class VoucherCodeBatchApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed();
    }

    public function test_superadmin_generates_a_one_time_csv_with_audit_and_no_plaintext_at_rest(): void
    {
        $admin = $this->admin('superadministrador');
        $voucherId = $this->batchVoucher($admin);

        $response = $this->actingAs($admin, 'platform')->post('/api/backoffice/vouchers/'.$voucherId.'/code-batches', ['quantity' => 3, 'reason' => 'Campanha de teste'], ['Accept' => 'application/json']);

        $response->assertCreated();
        $this->assertSame('text/csv; charset=utf-8', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('attachment;', (string) $response->headers->get('Content-Disposition'));
        $csv = $response->getContent();
        $this->assertSame(hash('sha256', $csv), $response->headers->get('X-Fokus-File-Sha256'));
        $batchId = $response->headers->get('X-Fokus-Batch-Id');
        $this->assertSame('/api/backoffice/vouchers/'.$voucherId.'/code-batches/'.$batchId, $response->headers->get('Location'));
        $lines = explode("\n", trim($csv));
        $this->assertSame("\u{FEFF}n\u{00BA};código", $lines[0]);
        $this->assertCount(4, $lines);
        $codes = array_map(fn (string $line) => explode(';', $line)[1], array_slice($lines, 1));
        foreach ($codes as $code) {
            $this->assertMatchesRegularExpression('/^FKS(-[0-9A-HJKMNP-TV-Z]{4}){5}$/', $code);
        }

        $stored = json_encode([DB::table('voucher_codes')->get(), DB::table('voucher_code_batches')->get(), DB::table('platform_audit_events')->get(), DB::table('vouchers')->get()]);
        foreach ($codes as $code) {
            $this->assertStringNotContainsString(str_replace('-', '', $code), $stored);
            $this->assertStringNotContainsString($code, $stored);
        }
        $event = DB::table('platform_audit_events')->where('action', 'backoffice.voucher_code_batch_generated')->first();
        $this->assertSame($batchId, $event->entity_id);
        $this->assertSame(3, json_decode((string) $event->metadata, true)['quantity']);

        $list = $this->actingAs($admin, 'platform')->getJson('/api/backoffice/vouchers/'.$voucherId.'/code-batches')->assertOk();
        $list->assertJsonPath('data.0.id', $batchId)->assertJsonPath('data.0.status', 'aguardando_confirmacao');
        $list->assertJsonPath('data.0.counts', ['disponivel' => 3, 'reservado' => 0, 'resgatado' => 0, 'revogado' => 0]);
        $this->actingAs($admin, 'platform')->getJson('/api/backoffice/vouchers/'.$voucherId)->assertOk()->assertJsonPath('voucher.code', null)->assertJsonPath('voucher.code_mode', 'batch');
    }

    public function test_commercial_admin_lists_batches_but_cannot_change_them(): void
    {
        $super = $this->admin('superadministrador');
        $voucherId = $this->batchVoucher($super);
        [$batchId] = $this->generate($super, $voucherId, 2);
        $commercial = $this->admin('administrador_comercial');
        $base = '/api/backoffice/vouchers/'.$voucherId.'/code-batches';

        $this->actingAs($commercial, 'platform')->getJson($base)->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($commercial, 'platform')->postJson($base, ['quantity' => 1, 'reason' => 'x'])->assertForbidden();
        $this->actingAs($commercial, 'platform')->postJson($base.'/'.$batchId.'/activate', ['confirm_saved' => true])->assertForbidden();
        $this->actingAs($commercial, 'platform')->postJson($base.'/'.$batchId.'/discard', ['reason' => 'x'])->assertForbidden();
        $this->actingAs($commercial, 'platform')->postJson($base.'/'.$batchId.'/revoke', ['reason' => 'x'])->assertForbidden();
        $this->actingAs($commercial, 'platform')->postJson($base.'/'.$batchId.'/codes/1/revoke', ['reason' => 'x'])->assertForbidden();

        $this->assertSame(1, DB::table('voucher_code_batches')->count());
        $this->assertSame('aguardando_confirmacao', DB::table('voucher_code_batches')->value('status'));
        $this->assertSame(2, DB::table('voucher_codes')->where('status', 'disponivel')->count());
    }

    public function test_activation_requires_the_saved_file_confirmation_and_happens_once(): void
    {
        $admin = $this->admin('superadministrador');
        $voucherId = $this->batchVoucher($admin);
        [$batchId] = $this->generate($admin, $voucherId, 1);
        $url = '/api/backoffice/vouchers/'.$voucherId.'/code-batches/'.$batchId.'/activate';

        $this->actingAs($admin, 'platform')->postJson($url, [])->assertUnprocessable()->assertJsonValidationErrors('confirm_saved');
        $this->actingAs($admin, 'platform')->postJson($url, ['confirm_saved' => false])->assertUnprocessable();
        $this->assertSame('aguardando_confirmacao', DB::table('voucher_code_batches')->value('status'));
        $this->actingAs($admin, 'platform')->postJson($url, ['confirm_saved' => true])->assertOk()->assertJsonPath('data.status', 'ativo');
        $this->actingAs($admin, 'platform')->postJson($url, ['confirm_saved' => true])->assertStatus(409);

        $this->assertSame($admin->id, DB::table('voucher_code_batches')->value('activated_by_platform_admin_id'));
        $this->assertSame(1, DB::table('platform_audit_events')->where('action', 'backoffice.voucher_code_batch_activated')->count());
    }

    public function test_discard_only_before_activation_and_invalidates_every_code(): void
    {
        $admin = $this->admin('superadministrador');
        $voucherId = $this->batchVoucher($admin);
        [$pendingBatch, $pendingCodes] = $this->generate($admin, $voucherId, 2);
        [$activeBatch] = $this->generate($admin, $voucherId, 1);
        $base = '/api/backoffice/vouchers/'.$voucherId.'/code-batches/';
        $this->actingAs($admin, 'platform')->postJson($base.$activeBatch.'/activate', ['confirm_saved' => true])->assertOk();

        $this->actingAs($admin, 'platform')->postJson($base.$pendingBatch.'/discard', [])->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->actingAs($admin, 'platform')->postJson($base.$pendingBatch.'/discard', ['reason' => 'Arquivo perdido'])->assertOk()->assertJsonPath('data.status', 'descartado');
        $this->actingAs($admin, 'platform')->postJson($base.$activeBatch.'/discard', ['reason' => 'Tarde demais'])->assertStatus(409);
        $this->actingAs($admin, 'platform')->postJson($base.$pendingBatch.'/activate', ['confirm_saved' => true])->assertStatus(409);

        $this->assertSame(2, DB::table('voucher_codes')->where('batch_id', $pendingBatch)->where('status', 'revogado')->count());
        $this->assertSame('ativo', DB::table('voucher_code_batches')->where('id', $activeBatch)->value('status'));
        $this->assertRefused($pendingCodes[0], $this->company());
    }

    public function test_batch_revocation_keeps_codes_in_payment_and_reports_the_counts(): void
    {
        $admin = $this->admin('superadministrador');
        $voucherId = $this->batchVoucher($admin);
        [$batchId, $codes] = $this->generate($admin, $voucherId, 3);
        $base = '/api/backoffice/vouchers/'.$voucherId.'/code-batches/'.$batchId;
        $this->actingAs($admin, 'platform')->postJson($base.'/activate', ['confirm_saved' => true])->assertOk();
        $paying = $this->company();
        $this->reserve($codes[0], $paying);

        $this->actingAs($admin, 'platform')->postJson($base.'/revoke', ['reason' => 'Lista vazou'])->assertOk()
            ->assertJsonPath('data', ['revogados' => 2, 'em_pagamento' => 1, 'resgatados' => 0]);
        $this->actingAs($admin, 'platform')->postJson($base.'/revoke', ['reason' => 'De novo'])->assertStatus(409);

        $this->assertSame('revogado', DB::table('voucher_code_batches')->value('status'));
        $this->assertSame('disponivel', DB::table('voucher_codes')->where('batch_id', $batchId)->where('serial', 1)->value('status'));
        $this->assertSame(2, DB::table('voucher_codes')->where('batch_id', $batchId)->where('status', 'revogado')->count());
        $this->assertRefused($codes[1], $this->company());
        $metadata = json_decode((string) DB::table('platform_audit_events')->where('action', 'backoffice.voucher_code_batch_revoked')->value('metadata'), true);
        $this->assertSame([2, 1, 0], [$metadata['revogados'], $metadata['em_pagamento'], $metadata['resgatados']]);
    }

    public function test_single_code_revocation_refuses_codes_in_payment_and_is_terminal(): void
    {
        $admin = $this->admin('superadministrador');
        $voucherId = $this->batchVoucher($admin);
        [$batchId, $codes] = $this->generate($admin, $voucherId, 2);
        $base = '/api/backoffice/vouchers/'.$voucherId.'/code-batches/'.$batchId;
        $this->actingAs($admin, 'platform')->postJson($base.'/activate', ['confirm_saved' => true])->assertOk();
        $this->reserve($codes[0], $this->company());

        $this->actingAs($admin, 'platform')->postJson($base.'/codes/1/revoke', ['reason' => 'Enviado errado'])->assertStatus(409);
        $this->actingAs($admin, 'platform')->postJson($base.'/codes/2/revoke', ['reason' => 'Enviado errado'])->assertOk()
            ->assertJsonPath('data.serial', 2)->assertJsonPath('data.situacao', 'revogado')->assertJsonPath('data.final', substr($codes[1], -4));
        $this->actingAs($admin, 'platform')->postJson($base.'/codes/2/revoke', ['reason' => 'De novo'])->assertStatus(409);
        $this->actingAs($admin, 'platform')->postJson($base.'/codes/99/revoke', ['reason' => 'Não existe'])->assertNotFound();

        $this->assertSame('disponivel', DB::table('voucher_codes')->where('batch_id', $batchId)->where('serial', 1)->value('status'));
        $this->assertRefused($codes[1], $this->company());
        $this->assertSame(1, DB::table('platform_audit_events')->where('action', 'backoffice.voucher_code_batch_code_revoked')->count());
    }

    public function test_report_and_lookup_show_only_serial_and_final_and_lookup_is_limited(): void
    {
        $admin = $this->admin('superadministrador');
        $voucherId = $this->batchVoucher($admin);
        [$batchId, $codes] = $this->generate($admin, $voucherId, 2);
        $base = '/api/backoffice/vouchers/'.$voucherId.'/code-batches/'.$batchId;
        $this->actingAs($admin, 'platform')->postJson($base.'/activate', ['confirm_saved' => true])->assertOk();
        $this->reserve($codes[0], $this->company());

        $report = $this->actingAs($admin, 'platform')->get($base.'/report')->assertOk();
        $this->assertStringContainsString('no-store', (string) $report->headers->get('Cache-Control'));
        $this->assertSame([
            "\u{FEFF}n\u{00BA};final;situação;resgatado em",
            '1;'.substr($codes[0], -4).';reservado;',
            '2;'.substr($codes[1], -4).';disponível;',
        ], explode("\n", trim($report->getContent())));
        foreach ($codes as $code) {
            $this->assertStringNotContainsString(str_replace('-', '', $code), $report->getContent());
        }

        $typed = strtolower(str_replace('-', ' ', $codes[1]));
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers/code-lookup', ['code' => $typed])->assertOk()
            ->assertJsonPath('data.batch_id', $batchId)->assertJsonPath('data.serial', 2)->assertJsonPath('data.situacao', 'disponível')
            ->assertJsonMissingPath('data.code_hash');
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers/code-lookup', ['code' => 'FKS-0000-0000-0000-0000-0000'])->assertNotFound();
        $found = DB::table('platform_audit_events')->where('action', 'backoffice.voucher_code_batch_code_looked_up')->pluck('metadata')
            ->map(fn ($metadata) => json_decode((string) $metadata, true)['found'])->sort()->values()->all();
        $this->assertSame([false, true], $found);
        for ($attempt = 3; $attempt <= 20; $attempt++) {
            $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers/code-lookup', ['code' => 'NADA'])->assertNotFound();
        }
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers/code-lookup', ['code' => $typed])->assertStatus(429);
    }

    public function test_batch_voucher_never_takes_a_shared_code(): void
    {
        $admin = $this->admin('superadministrador');
        $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers', [
            'code_mode' => 'batch', 'code' => 'CAMPANHA10', 'discount_type' => 'percentage', 'discount_value' => 10,
        ])->assertUnprocessable()->assertJsonValidationErrors('code');
        $voucherId = $this->batchVoucher($admin);
        $internal = DB::table('vouchers')->where('id', $voucherId)->value('code');

        $this->actingAs($admin, 'platform')->patchJson('/api/backoffice/vouchers/'.$voucherId, ['code' => 'CAMPANHA10'])->assertUnprocessable();
        $this->assertSame($internal, DB::table('vouchers')->where('id', $voucherId)->value('code'));
        $this->assertRefused($internal, $this->company());
        $this->assertSame(0, DB::table('vouchers')->where('code', 'CAMPANHA10')->count());
    }

    private function admin(string $role): PlatformAdmin
    {
        return PlatformAdmin::create([
            'id' => PrefixedUlid::make('PAD'), 'name' => 'Equipe Fokus',
            'email' => 'lote-'.PlatformAdmin::count().'@example.test',
            'password' => Hash::make('SenhaInterna!2026'), 'status' => 'ativo',
            'platform_role_id' => PlatformRole::where('code', $role)->value('id'),
            'email_verified_at' => now(),
        ]);
    }

    private function batchVoucher(PlatformAdmin $admin): string
    {
        $response = $this->actingAs($admin, 'platform')->postJson('/api/backoffice/vouchers', [
            'code_mode' => 'batch', 'name' => 'Campanha de lote', 'discount_type' => 'percentage', 'discount_value' => 10,
        ])->assertCreated()->assertJsonPath('code', null)->assertJsonPath('code_mode', 'batch');

        return $response->json('id');
    }

    /** @return array{0: string, 1: list<string>} */
    private function generate(PlatformAdmin $admin, string $voucherId, int $quantity): array
    {
        $response = $this->actingAs($admin, 'platform')->post('/api/backoffice/vouchers/'.$voucherId.'/code-batches', ['quantity' => $quantity, 'reason' => 'Campanha'], ['Accept' => 'application/json'])->assertCreated();
        $codes = array_map(fn (string $line) => explode(';', $line)[1], array_slice(explode("\n", trim($response->getContent())), 1));

        return [$response->headers->get('X-Fokus-Batch-Id'), $codes];
    }

    private function company(): string
    {
        $companyId = PrefixedUlid::make('EMP');
        DB::table('companies')->insert([
            'id' => $companyId, 'document_type' => 'cnpj',
            'document_number' => '11222333000'.str_pad((string) (181 + DB::table('companies')->count()), 3, '0', STR_PAD_LEFT),
            'legal_name' => 'Empresa de Teste', 'status' => 'ativa', 'version' => 1, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $companyId;
    }

    private function reserve(string $code, string $companyId): void
    {
        $manager = app(VoucherManager::class);
        $productId = DB::table('products')->where('code', 'law')->value('id');
        $voucher = $manager->findEligible($code, $productId, $companyId);
        $manager->reserve($voucher, $companyId, 'lote-'.$companyId, ['voucher_id' => $voucher->id, 'code' => $voucher->code]);
    }

    private function assertRefused(string $code, string $companyId): void
    {
        try {
            app(VoucherManager::class)->findEligible($code, DB::table('products')->where('code', 'law')->value('id'), $companyId);
            $this->fail('Código aceito quando devia ser recusado.');
        } catch (HttpException $exception) {
            $this->assertSame(422, $exception->getStatusCode());
            $this->assertSame('Voucher inválido ou indisponível.', $exception->getMessage());
        }
    }
}
