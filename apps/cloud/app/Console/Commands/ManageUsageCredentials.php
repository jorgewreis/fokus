<?php

namespace App\Console\Commands;

use App\Services\UsageIngestionCredentials;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/** REI-176: cria, lista, rotaciona e revoga as credenciais das origens de métricas de uso. */
class ManageUsageCredentials extends Command
{
    protected $signature = 'usage:credentials
        {action : create, list, rotate ou revoke}
        {--product= : Código do produto (law ou lead), para create}
        {--name= : Nome da origem, para create}
        {--company= : Id da empresa, para create; sem ele, vale para qualquer empresa com assinatura vigente do produto}
        {--id= : Id da credencial, para rotate e revoke}
        {--grace=24 : Horas em que o segredo anterior segue aceito, para rotate (0 a 168)}';

    protected $description = 'Gerencia as credenciais das origens que enviam métricas de uso ao Cloud.';

    public function handle(UsageIngestionCredentials $credentials): int
    {
        try {
            return match ((string) $this->argument('action')) {
                'create' => $this->create($credentials),
                'list' => $this->listCredentials(),
                'rotate' => $this->rotate($credentials),
                'revoke' => $this->revoke($credentials),
                default => $this->unknownAction(),
            };
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }
    }

    private function create(UsageIngestionCredentials $credentials): int
    {
        $company = $this->option('company');
        $created = $credentials->create((string) $this->option('product'), (string) $this->option('name'), $company ? (string) $company : null);
        $this->info('Credencial criada: '.$created['id']);
        $this->showSecret($created['secret']);

        return self::SUCCESS;
    }

    private function listCredentials(): int
    {
        $rows = DB::table('usage_ingestion_credentials as credential')
            ->join('products as product', 'product.id', '=', 'credential.product_id')
            ->orderBy('credential.created_at')
            ->get(['credential.id', 'credential.name', 'product.code', 'credential.company_id', 'credential.last_used_at', 'credential.previous_expires_at', 'credential.revoked_at']);
        $this->table(['Id', 'Origem', 'Produto', 'Empresa', 'Último uso', 'Segredo anterior até', 'Revogada em'],
            $rows->map(fn ($row) => [$row->id, $row->name, $row->code, $row->company_id ?? 'qualquer com assinatura', $row->last_used_at ?? '-', $row->previous_expires_at ?? '-', $row->revoked_at ?? '-'])->all());

        return self::SUCCESS;
    }

    private function rotate(UsageIngestionCredentials $credentials): int
    {
        $grace = filter_var($this->option('grace'), FILTER_VALIDATE_INT);
        if ($grace === false) {
            throw new InvalidArgumentException('A janela da rotação deve ser um número inteiro de horas.');
        }
        $secret = $credentials->rotate((string) $this->option('id'), $grace);
        $this->info($grace > 0 ? "Segredo trocado. O anterior segue aceito por {$grace} h." : 'Segredo trocado. O anterior deixou de valer.');
        $this->showSecret($secret);

        return self::SUCCESS;
    }

    private function revoke(UsageIngestionCredentials $credentials): int
    {
        $credentials->revoke((string) $this->option('id'));
        $this->info('Credencial revogada.');

        return self::SUCCESS;
    }

    private function showSecret(string $secret): void
    {
        $this->line('Segredo (exibido só agora; guarde no ambiente da origem): '.$secret);
    }

    private function unknownAction(): int
    {
        $this->error('Ação desconhecida. Use create, list, rotate ou revoke.');

        return self::FAILURE;
    }
}
