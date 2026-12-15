<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\PlatformAudit;
use App\Services\VoucherCodeBatchManager;
use App\Services\VoucherCodeGenerator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;

/**
 * API do lote de códigos individuais de voucher (REI-798). Gerar, ativar,
 * descartar e revogar cabem só ao superadministrador. Nenhuma resposta nem
 * evento de auditoria leva código em claro ou digest; o CSV da geração é a
 * única saída do código e não é guardado.
 */
class VoucherCodeBatchController extends Controller
{
    private const LOOKUP_LIMIT = 20;

    public function __construct(private readonly VoucherCodeBatchManager $batches) {}

    public function index(string $voucher)
    {
        abort_unless(DB::table('vouchers')->where('id', $voucher)->exists(), 404, 'Voucher não encontrado.');

        return response()->json(['data' => $this->batches->summaries($voucher)]);
    }

    public function store(Request $request, string $voucher, VoucherCodeGenerator $generator, PlatformAudit $audit)
    {
        $this->ensureSuperadmin($request);
        $data = $request->validate([
            'quantity' => ['required', 'integer', 'min:1', 'max:'.VoucherCodeGenerator::MAX_QUANTITY],
            'prefix' => ['nullable', 'string', 'regex:/\A[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{2,6}\z/'],
            'reason' => ['required', 'string', 'max:1000'],
        ]);
        abort_unless(DB::table('vouchers')->where('id', $voucher)->exists(), 404, 'Voucher não encontrado.');
        $result = $generator->generate($voucher, (int) $data['quantity'], $data['prefix'] ?? 'FKS', $request->user()->id, $data['reason']);
        $batch = $result['batch'];
        $audit->record($request->user()->id, 'backoffice.voucher_code_batch_generated', 'voucher_code_batch', $batch->id, reason: $data['reason'],
            metadata: ['voucher_id' => $voucher, 'quantity' => (int) $batch->quantity, 'prefix' => $batch->prefix, 'file_sha256' => $batch->file_sha256],
            after: ['status' => $batch->status], request: $request);

        return response($result['csv'], 201, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="voucher-'.$voucher.'-lote-'.$batch->id.'.csv"',
            'Cache-Control' => 'no-store, private',
            'Location' => '/api/backoffice/vouchers/'.$voucher.'/code-batches/'.$batch->id,
            'X-Fokus-File-Sha256' => $batch->file_sha256,
            'X-Fokus-Batch-Id' => $batch->id,
        ]);
    }

    public function activate(Request $request, string $voucher, string $batch, PlatformAudit $audit)
    {
        $this->ensureSuperadmin($request);
        $request->validate(['confirm_saved' => ['required', 'accepted']]);
        $activated = $this->batches->activate($voucher, $batch, $request->user()->id);
        $audit->record($request->user()->id, 'backoffice.voucher_code_batch_activated', 'voucher_code_batch', $batch, reason: 'Arquivo dos códigos salvo.',
            metadata: ['voucher_id' => $voucher], before: ['status' => 'aguardando_confirmacao'], after: ['status' => $activated->status], request: $request);

        return response()->json(['data' => $this->batches->present($activated), 'message' => 'Lote ativado. Os códigos já podem ser usados.']);
    }

    public function discard(Request $request, string $voucher, string $batch, PlatformAudit $audit)
    {
        $this->ensureSuperadmin($request);
        $data = $request->validate(['reason' => ['required', 'string', 'max:1000']]);
        $discarded = $this->batches->discard($voucher, $batch, $request->user()->id, $data['reason']);
        $audit->record($request->user()->id, 'backoffice.voucher_code_batch_discarded', 'voucher_code_batch', $batch, reason: $data['reason'],
            metadata: ['voucher_id' => $voucher], before: ['status' => 'aguardando_confirmacao'], after: ['status' => $discarded->status], request: $request);

        return response()->json(['data' => $this->batches->present($discarded), 'message' => 'Lote descartado. Nenhum código dele vale.']);
    }

    public function revoke(Request $request, string $voucher, string $batch, PlatformAudit $audit)
    {
        $this->ensureSuperadmin($request);
        $data = $request->validate(['reason' => ['required', 'string', 'max:1000']]);
        $summary = $this->batches->revoke($voucher, $batch, $request->user()->id, $data['reason']);
        $audit->record($request->user()->id, 'backoffice.voucher_code_batch_revoked', 'voucher_code_batch', $batch, reason: $data['reason'],
            metadata: ['voucher_id' => $voucher, ...$summary], before: ['status' => 'ativo'], after: ['status' => 'revogado'], request: $request);

        return response()->json(['data' => $summary, 'message' => 'Lote revogado.']);
    }

    public function revokeCode(Request $request, string $voucher, string $batch, int $serial, PlatformAudit $audit)
    {
        $this->ensureSuperadmin($request);
        $data = $request->validate(['reason' => ['required', 'string', 'max:1000']]);
        $code = $this->batches->revokeCode($voucher, $batch, $serial);
        $audit->record($request->user()->id, 'backoffice.voucher_code_batch_code_revoked', 'voucher_code_batch', $batch, reason: $data['reason'],
            metadata: ['voucher_id' => $voucher, 'serial' => $code['serial'], 'code_hint' => $code['final']], after: ['status' => 'revogado'], request: $request);

        return response()->json(['data' => $code, 'message' => 'Código revogado.']);
    }

    public function report(Request $request, string $voucher, string $batch, PlatformAudit $audit)
    {
        $csv = $this->batches->report($voucher, $batch);
        $audit->record($request->user()->id, 'backoffice.voucher_code_batch_report_exported', 'voucher_code_batch', $batch, reason: 'Relatório de situação do lote.',
            metadata: ['voucher_id' => $voucher, 'rows' => max(0, substr_count($csv, "\n") - 1)], request: $request);

        return response($csv, 200, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="voucher-'.$voucher.'-lote-'.$batch.'-situacao.csv"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    public function lookup(Request $request, PlatformAudit $audit)
    {
        $data = $request->validate(['code' => ['required', 'string', 'max:64'], 'voucher_id' => ['nullable', 'string', 'max:30']]);
        $key = 'voucher-code-lookup:admin:'.$request->user()->id;
        abort_if(RateLimiter::tooManyAttempts($key, self::LOOKUP_LIMIT), 429, 'Muitas consultas. Aguarde um minuto e tente novamente.');
        RateLimiter::hit($key, 60);
        // Na tela do voucher a consulta fica restrita a ele: código de outro voucher responde como inexistente.
        $voucherId = $data['voucher_id'] ?? null;
        $found = $this->batches->lookup($data['code'], $voucherId);
        $audit->record($request->user()->id, 'backoffice.voucher_code_batch_code_looked_up', 'voucher_code_batch', $found['batch_id'] ?? null, reason: 'Consulta por código exato.',
            metadata: ['found' => $found !== null, 'voucher_id' => $voucherId, 'serial' => $found['serial'] ?? null, 'code_hint' => $found['final'] ?? null], request: $request);
        abort_unless($found, 404, $voucherId !== null ? 'Código não encontrado neste voucher.' : 'Nenhum código de lote corresponde ao valor informado.');

        return response()->json(['data' => $found]);
    }

    private function ensureSuperadmin(Request $request): void
    {
        abort_unless(
            $request->user()?->role()->where('code', 'superadministrador')->exists(),
            403,
            'Somente o superadministrador pode gerar, ativar, descartar ou revogar lotes de códigos.',
        );
    }
}
