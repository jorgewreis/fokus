<?php

namespace App\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * REI-176: credenciais das origens que enviam métricas de uso. Cada uma é identificável (id no cabeçalho),
 * presa a um produto e, quando definido, a uma empresa, e pode ser rotacionada com uma janela curta.
 */
final class UsageIngestionCredentials
{
    public const DEFAULT_GRACE_HOURS = 24;

    public const MAX_GRACE_HOURS = 168;

    /** Assinaturas em que o produto segue instalado e, portanto, pode reportar uso. */
    public const REPORTING_SUBSCRIPTION_STATUSES = ['ativa', 'inadimplente', 'suspensa', 'cancelamento_agendado'];

    private const ID_PATTERN = '/^UIC-[0-9A-HJKMNP-TV-Z]{26}$/';

    private const CONTEXT = 'usage:credentials';

    public function __construct(private readonly PlatformAudit $audit) {}

    /** @return array{id: string, secret: string} */
    public function create(string $productCode, string $name, ?string $companyId = null): array
    {
        $name = trim($name);
        if ($name === '' || mb_strlen($name) > 120) {
            throw new InvalidArgumentException('Informe um nome de até 120 caracteres para a origem.');
        }
        $productId = DB::table('products')->where('code', $productCode)->value('id');
        if (! $productId) {
            throw new InvalidArgumentException('Produto não encontrado.');
        }
        if ($companyId !== null && ! DB::table('companies')->where('id', $companyId)->exists()) {
            throw new InvalidArgumentException('Empresa não encontrada.');
        }
        $id = PrefixedUlid::make('UIC');
        $secret = $this->newSecret();
        DB::table('usage_ingestion_credentials')->insert([
            'id' => $id, 'name' => $name, 'product_id' => $productId, 'company_id' => $companyId,
            'secret_hash' => $this->hash($secret), 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->audit->record(null, 'usage_credential_created', 'usage_ingestion_credential', $id, $companyId,
            'Credencial de métricas de uso criada.', metadata: ['product_code' => $productCode, 'name' => $name],
            actorType: 'system', channel: 'cli', originContext: self::CONTEXT);

        return ['id' => $id, 'secret' => $secret];
    }

    /** Troca o segredo; o anterior segue aceito por $graceHours horas (0 encerra na hora). */
    public function rotate(string $id, int $graceHours = self::DEFAULT_GRACE_HOURS): string
    {
        if ($graceHours < 0 || $graceHours > self::MAX_GRACE_HOURS) {
            throw new InvalidArgumentException('A janela da rotação vai de 0 a '.self::MAX_GRACE_HOURS.' horas.');
        }
        $secret = $this->newSecret();
        $credential = DB::transaction(function () use ($id, $secret, $graceHours) {
            $credential = DB::table('usage_ingestion_credentials')->where('id', $id)->whereNull('revoked_at')->lockForUpdate()->first();
            if (! $credential) {
                throw new InvalidArgumentException('Credencial não encontrada ou revogada.');
            }
            DB::table('usage_ingestion_credentials')->where('id', $id)->update([
                'secret_hash' => $this->hash($secret),
                'previous_secret_hash' => $graceHours > 0 ? $credential->secret_hash : null,
                'previous_expires_at' => $graceHours > 0 ? now()->addHours($graceHours) : null,
                'updated_at' => now(),
            ]);

            return $credential;
        });
        $this->audit->record(null, 'usage_credential_rotated', 'usage_ingestion_credential', $id, $credential->company_id,
            'Segredo da credencial de métricas de uso trocado.', metadata: ['grace_hours' => $graceHours],
            actorType: 'system', channel: 'cli', originContext: self::CONTEXT);

        return $secret;
    }

    public function revoke(string $id): void
    {
        $credential = DB::table('usage_ingestion_credentials')->where('id', $id)->whereNull('revoked_at')->first();
        if (! $credential) {
            throw new InvalidArgumentException('Credencial não encontrada ou já revogada.');
        }
        DB::table('usage_ingestion_credentials')->where('id', $id)->update([
            'revoked_at' => now(), 'previous_secret_hash' => null, 'previous_expires_at' => null, 'updated_at' => now(),
        ]);
        $this->audit->record(null, 'usage_credential_revoked', 'usage_ingestion_credential', $id, $credential->company_id,
            'Credencial de métricas de uso revogada.', actorType: 'system', channel: 'cli', originContext: self::CONTEXT);
    }

    /** Credencial ativa cujo segredo confere (o atual ou o anterior dentro da janela), ou null. */
    public function authenticate(?string $id, ?string $secret): ?object
    {
        $hash = $this->hash((string) $secret);
        if (! is_string($id) || ! preg_match(self::ID_PATTERN, $id) || ! is_string($secret) || $secret === '') {
            return null;
        }
        $credential = DB::table('usage_ingestion_credentials as credential')
            ->join('products as product', 'product.id', '=', 'credential.product_id')
            ->where('credential.id', $id)->whereNull('credential.revoked_at')
            ->select('credential.*', 'product.code as product_code')->first();
        if (! $credential) {
            return null;
        }
        $current = hash_equals($credential->secret_hash, $hash);
        $previous = $credential->previous_secret_hash !== null && $credential->previous_expires_at !== null
            && now()->lt($credential->previous_expires_at) && hash_equals($credential->previous_secret_hash, $hash);

        return $current || $previous ? $credential : null;
    }

    /** Motivo da recusa, ou null quando a credencial pode gravar o uso desta empresa neste produto. */
    public function denialReason(object $credential, string $productCode, string $companyId): ?string
    {
        if ($credential->product_code !== $productCode) {
            return 'product_mismatch';
        }
        if ($credential->company_id !== null && $credential->company_id !== $companyId) {
            return 'company_out_of_scope';
        }
        $subscribed = DB::table('subscriptions')->where('company_id', $companyId)->where('product_id', $credential->product_id)
            ->whereIn('status', self::REPORTING_SUBSCRIPTION_STATUSES)->exists();

        return $subscribed ? null : 'no_reporting_subscription';
    }

    public function recordDenial(object $credential, string $productCode, string $companyId, string $reason, Request $request): void
    {
        $companyExists = DB::table('companies')->where('id', $companyId)->exists();
        $this->audit->record(null, 'usage_ingestion_denied', 'usage_ingestion_credential', $credential->id,
            $companyExists ? $companyId : null, 'Envio de métricas de uso recusado.',
            metadata: ['reason' => $reason, 'product_code' => $productCode, 'credential_product' => $credential->product_code],
            request: $request, actorType: 'gateway', channel: 'http');
    }

    public function markUsed(string $id): void
    {
        DB::table('usage_ingestion_credentials')->where('id', $id)->update(['last_used_at' => now()]);
    }

    private function newSecret(): string
    {
        return bin2hex(random_bytes(32));
    }

    private function hash(string $secret): string
    {
        return hash('sha256', $secret);
    }
}
