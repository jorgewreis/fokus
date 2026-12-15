<?php

namespace App\Services;

use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use RuntimeException;

/**
 * Gera os códigos individuais de um lote (REI-798). Cada código tem 20
 * símbolos Crockford base32 sorteados com random_int (100 bits). O banco
 * guarda só o digest SHA-256 do código normalizado, o número de série e os 4
 * últimos símbolos; o código em claro existe apenas no CSV devolvido aqui.
 */
class VoucherCodeGenerator
{
    public const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

    public const SYMBOLS = 20;

    public const MAX_QUANTITY = 1000;

    public const HASH_VERSION = 1;

    private const CHUNK = 200;

    private const ATTEMPTS = 3;

    /**
     * Maiúsculas, sem espaços nem hífens, só o alfabeto e de 22 a 26
     * caracteres (prefixo de 2 a 6 mais os 20 símbolos). Fora disso, null.
     */
    public static function normalize(string $input): ?string
    {
        $value = str_replace([' ', '-'], '', strtoupper(trim($input)));
        $length = strlen($value);
        if ($length < 2 + self::SYMBOLS || $length > 6 + self::SYMBOLS) {
            return null;
        }

        return strspn($value, self::ALPHABET) === $length ? $value : null;
    }

    public static function digest(string $normalized): string
    {
        return hash('sha256', $normalized);
    }

    public static function validPrefix(string $prefix): bool
    {
        $length = strlen($prefix);

        return $length >= 2 && $length <= 6 && strspn($prefix, self::ALPHABET) === $length;
    }

    /**
     * @return array{batch: object, csv: string}
     */
    public function generate(string $voucherId, int $quantity, string $prefix, string $adminId, ?string $reason = null): array
    {
        if ($quantity < 1 || $quantity > self::MAX_QUANTITY) {
            throw new InvalidArgumentException('A quantidade de códigos vai de 1 a '.self::MAX_QUANTITY.'.');
        }
        $prefix = strtoupper(trim($prefix));
        if (! self::validPrefix($prefix)) {
            throw new InvalidArgumentException('O prefixo tem de 2 a 6 caracteres do alfabeto dos códigos.');
        }

        return DB::transaction(function () use ($voucherId, $quantity, $prefix, $adminId, $reason): array {
            // A linha do voucher é o mutex de toda escrita de lote e de código.
            $voucher = DB::table('vouchers')->where('id', $voucherId)->lockForUpdate()->first();
            abort_unless($voucher && $voucher->code_mode === 'batch', 422, 'O voucher não usa lote de códigos.');
            abort_if($voucher->status === 'encerrada', 422, 'Voucher arquivado não recebe novos códigos.');

            $batchId = PrefixedUlid::make('VCB');
            DB::table('voucher_code_batches')->insert([
                'id' => $batchId, 'voucher_id' => $voucherId, 'quantity' => $quantity, 'prefix' => $prefix,
                'status' => 'aguardando_confirmacao', 'reason' => $reason, 'created_by_platform_admin_id' => $adminId,
                'created_at' => now(), 'updated_at' => now(),
            ]);

            // BOM e ponto e vírgula: o Excel em português abre o arquivo sem trocar acentos nem colunas.
            $lines = ["\u{FEFF}n\u{00BA};código"];
            for ($start = 1; $start <= $quantity; $start += self::CHUNK) {
                $serials = range($start, min($quantity, $start + self::CHUNK - 1));
                foreach ($this->insertChunk($batchId, $voucherId, $prefix, $serials) as $serial => $code) {
                    $lines[] = $serial.';'.$code;
                }
            }
            $csv = implode("\n", $lines)."\n";
            DB::table('voucher_code_batches')->where('id', $batchId)->update(['file_sha256' => hash('sha256', $csv), 'updated_at' => now()]);

            return ['batch' => DB::table('voucher_code_batches')->where('id', $batchId)->first(), 'csv' => $csv];
        });
    }

    public static function format(string $prefix, string $symbols): string
    {
        return $prefix.'-'.implode('-', str_split($symbols, 4));
    }

    /**
     * @param  list<int>  $serials
     * @return array<int, string>
     */
    private function insertChunk(string $batchId, string $voucherId, string $prefix, array $serials): array
    {
        for ($attempt = 1; $attempt <= self::ATTEMPTS; $attempt++) {
            $codes = [];
            $rows = [];
            foreach ($serials as $serial) {
                $symbols = $this->symbols();
                $codes[$serial] = self::format($prefix, $symbols);
                $rows[] = [
                    'id' => PrefixedUlid::make('VCD'), 'batch_id' => $batchId, 'voucher_id' => $voucherId, 'serial' => $serial,
                    'code_hash' => self::digest($prefix.$symbols), 'hash_version' => self::HASH_VERSION,
                    'code_hint' => substr($symbols, -4), 'status' => 'disponivel',
                    'created_at' => now(), 'updated_at' => now(),
                ];
            }
            if (count(array_unique(array_column($rows, 'code_hash'))) !== count($rows)) {
                continue;
            }
            try {
                DB::table('voucher_codes')->insert($rows);

                return $codes;
            } catch (UniqueConstraintViolationException) {
                // Colisão de digest (probabilidade desprezível): sorteia o bloco de novo.
            }
        }

        throw new RuntimeException('Não foi possível gerar códigos únicos para o lote.');
    }

    private function symbols(): string
    {
        $symbols = '';
        for ($i = 0; $i < self::SYMBOLS; $i++) {
            $symbols .= self::ALPHABET[random_int(0, 31)];
        }

        return $symbols;
    }
}
