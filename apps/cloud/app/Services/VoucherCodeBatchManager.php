<?php

namespace App\Services;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Ciclo de vida do lote de códigos (REI-798):
 * aguardando_confirmacao -> ativo -> revogado, ou aguardando_confirmacao -> descartado.
 *
 * A linha do voucher é o mutex de toda escrita de lote e de código: cada ação
 * trava o voucher, depois o lote, depois os códigos. "Reservado" é derivado
 * das reservas vivas e nunca é gravado. Nenhum método devolve código em claro
 * nem digest.
 */
class VoucherCodeBatchManager
{
    public const LABELS = ['disponivel' => 'disponível', 'reservado' => 'reservado', 'resgatado' => 'resgatado', 'revogado' => 'revogado'];

    /** @return list<array<string, mixed>> */
    public function summaries(string $voucherId): array
    {
        $batches = DB::table('voucher_code_batches')->where('voucher_id', $voucherId)->orderBy('created_at')->orderBy('id')->get();
        $counts = DB::table('voucher_codes')->where('voucher_id', $voucherId)
            ->selectRaw('batch_id, status, count(*) as total')->groupBy('batch_id', 'status')->get()
            ->groupBy('batch_id');
        $reserved = DB::table('voucher_codes as code')->join('voucher_redemption_reservations as reservation', 'reservation.voucher_code_id', '=', 'code.id')
            ->where('code.voucher_id', $voucherId)->where('code.status', 'disponivel')
            ->where('reservation.status', 'pending')->where('reservation.expires_at', '>', now())
            ->selectRaw('code.batch_id, count(distinct code.id) as total')->groupBy('code.batch_id')->pluck('total', 'batch_id');

        return $batches->map(function (object $batch) use ($counts, $reserved): array {
            $byStatus = collect($counts->get($batch->id, []))->pluck('total', 'status');
            $reservedCount = (int) ($reserved[$batch->id] ?? 0);

            return [
                ...$this->present($batch),
                'counts' => [
                    'disponivel' => (int) ($byStatus['disponivel'] ?? 0) - $reservedCount,
                    'reservado' => $reservedCount,
                    'resgatado' => (int) ($byStatus['resgatado'] ?? 0),
                    'revogado' => (int) ($byStatus['revogado'] ?? 0),
                ],
            ];
        })->all();
    }

    public function activate(string $voucherId, string $batchId, string $adminId): object
    {
        return DB::transaction(function () use ($voucherId, $batchId, $adminId): object {
            [$voucher, $batch] = $this->lock($voucherId, $batchId);
            abort_if($voucher->status === 'encerrada', 422, 'Voucher arquivado não ativa lotes.');
            abort_unless($batch->status === 'aguardando_confirmacao', 409, 'Só um lote aguardando confirmação pode ser ativado.');
            DB::table('voucher_code_batches')->where('id', $batchId)->update([
                'status' => 'ativo', 'activated_by_platform_admin_id' => $adminId, 'activated_at' => now(), 'updated_at' => now(),
            ]);

            return DB::table('voucher_code_batches')->where('id', $batchId)->first();
        });
    }

    public function discard(string $voucherId, string $batchId, string $adminId, string $reason): object
    {
        return DB::transaction(function () use ($voucherId, $batchId, $adminId, $reason): object {
            [, $batch] = $this->lock($voucherId, $batchId);
            abort_unless($batch->status === 'aguardando_confirmacao', 409, 'Só um lote aguardando confirmação pode ser descartado. Depois da ativação, revogue o lote.');
            DB::table('voucher_codes')->where('batch_id', $batchId)->where('status', 'disponivel')
                ->update(['status' => 'revogado', 'revoked_at' => now(), 'updated_at' => now()]);
            DB::table('voucher_code_batches')->where('id', $batchId)->update([
                'status' => 'descartado', 'reason' => $reason, 'revoked_by_platform_admin_id' => $adminId, 'revoked_at' => now(), 'updated_at' => now(),
            ]);

            return DB::table('voucher_code_batches')->where('id', $batchId)->first();
        });
    }

    /**
     * Revoga os códigos disponíveis do lote. Códigos com reserva viva ficam de
     * fora e voltam como em_pagamento: o pagamento já iniciado é honrado (D1).
     *
     * @return array{revogados: int, em_pagamento: int, resgatados: int}
     */
    public function revoke(string $voucherId, string $batchId, string $adminId, string $reason): array
    {
        return DB::transaction(function () use ($voucherId, $batchId, $adminId, $reason): array {
            [, $batch] = $this->lock($voucherId, $batchId);
            abort_unless($batch->status === 'ativo', 409, 'Só um lote ativo pode ser revogado.');
            $inPayment = DB::table('voucher_codes')->where('batch_id', $batchId)->where('status', 'disponivel')
                ->whereExists(fn (Builder $query) => $this->liveReservationOf($query))->lockForUpdate()->pluck('id');
            $revoked = DB::table('voucher_codes')->where('batch_id', $batchId)->where('status', 'disponivel')
                ->whereNotIn('id', $inPayment)->update(['status' => 'revogado', 'revoked_at' => now(), 'updated_at' => now()]);
            DB::table('voucher_code_batches')->where('id', $batchId)->update([
                'status' => 'revogado', 'reason' => $reason, 'revoked_by_platform_admin_id' => $adminId, 'revoked_at' => now(), 'updated_at' => now(),
            ]);

            return [
                'revogados' => $revoked,
                'em_pagamento' => $inPayment->count(),
                'resgatados' => DB::table('voucher_codes')->where('batch_id', $batchId)->where('status', 'resgatado')->count(),
            ];
        });
    }

    /** @return array<string, mixed> */
    public function revokeCode(string $voucherId, string $batchId, int $serial): array
    {
        return DB::transaction(function () use ($voucherId, $batchId, $serial): array {
            $this->lock($voucherId, $batchId);
            $code = DB::table('voucher_codes')->where('batch_id', $batchId)->where('serial', $serial)->lockForUpdate()->first();
            abort_unless($code, 404, 'Código não encontrado neste lote.');
            abort_unless($code->status === 'disponivel', 409, 'Só um código disponível pode ser revogado.');
            abort_if(DB::table('voucher_redemption_reservations')->where('voucher_code_id', $code->id)->where('status', 'pending')
                ->where('expires_at', '>', now())->sharedLock()->first(['id']) !== null, 409, 'O código tem um pagamento em andamento e não pode ser revogado agora.');
            DB::table('voucher_codes')->where('id', $code->id)->where('status', 'disponivel')
                ->update(['status' => 'revogado', 'revoked_at' => now(), 'updated_at' => now()]);

            return $this->presentCode(DB::table('voucher_codes')->where('id', $code->id)->first());
        });
    }

    /** Linhas do relatório de situação, sem código em claro. */
    public function report(string $voucherId, string $batchId): string
    {
        $batch = DB::table('voucher_code_batches')->where('id', $batchId)->where('voucher_id', $voucherId)->first();
        abort_unless($batch, 404, 'Lote não encontrado.');
        $lines = ["\u{FEFF}n\u{00BA};final;situação;resgatado em"];
        foreach ($this->codesWithState($batchId)->get() as $code) {
            $lines[] = implode(';', [$code->serial, $code->code_hint, self::LABELS[$code->state], $code->redeemed_at ? (string) $code->redeemed_at : '']);
        }

        return implode("\n", $lines)."\n";
    }

    /** Consulta por código exato. Devolve null quando o código não existe. */
    public function lookup(string $input): ?array
    {
        $normalized = VoucherCodeGenerator::normalize($input);
        if ($normalized === null) {
            return null;
        }
        $code = $this->codesWithState(null)->where('code.code_hash', VoucherCodeGenerator::digest($normalized))->first();

        return $code ? ['voucher_id' => $code->voucher_id, 'batch_id' => $code->batch_id, ...$this->presentCode($code)] : null;
    }

    /** @return array<string, mixed> */
    public function present(object $batch): array
    {
        return [
            'id' => $batch->id, 'voucher_id' => $batch->voucher_id, 'quantity' => (int) $batch->quantity, 'prefix' => $batch->prefix,
            'status' => $batch->status, 'reason' => $batch->reason, 'file_sha256' => $batch->file_sha256,
            'created_at' => $batch->created_at, 'activated_at' => $batch->activated_at, 'revoked_at' => $batch->revoked_at,
        ];
    }

    /** @return array<string, mixed> */
    private function presentCode(object $code): array
    {
        $state = $code->state ?? $code->status;

        return ['serial' => (int) $code->serial, 'final' => $code->code_hint, 'situacao' => self::LABELS[$state] ?? $state, 'redeemed_at' => $code->redeemed_at];
    }

    private function codesWithState(?string $batchId): Builder
    {
        return DB::table('voucher_codes as code')
            ->when($batchId, fn (Builder $query) => $query->where('code.batch_id', $batchId))
            ->select('code.id', 'code.voucher_id', 'code.batch_id', 'code.serial', 'code.code_hint', 'code.status', 'code.redeemed_at')
            ->selectRaw("case when code.status = 'disponivel' and exists (select 1 from voucher_redemption_reservations as reservation where reservation.voucher_code_id = code.id and reservation.status = 'pending' and reservation.expires_at > ?) then 'reservado' else code.status end as state", [now()])
            ->orderBy('code.serial');
    }

    private function liveReservationOf(Builder $query): void
    {
        $query->select(DB::raw(1))->from('voucher_redemption_reservations as reservation')
            ->whereColumn('reservation.voucher_code_id', 'voucher_codes.id')
            ->where('reservation.status', 'pending')->where('reservation.expires_at', '>', now());
    }

    /** @return array{0: object, 1: object} */
    private function lock(string $voucherId, string $batchId): array
    {
        $voucher = DB::table('vouchers')->where('id', $voucherId)->lockForUpdate()->first();
        abort_unless($voucher, 404, 'Voucher não encontrado.');
        $batch = DB::table('voucher_code_batches')->where('id', $batchId)->where('voucher_id', $voucherId)->lockForUpdate()->first();
        abort_unless($batch, 404, 'Lote não encontrado.');

        return [$voucher, $batch];
    }
}
