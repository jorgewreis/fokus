<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use App\Support\LawInternalSignature;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/** Avisos da equipe na faixa do topo do Fokus Law. O Cloud guarda e envia; quem mostra, só no período marcado, é o Law. */
final class LawNotices
{
    public const PATH = '/internal/platform-notices';

    public const KINDS = ['manutencao', 'instabilidade', 'comunicado'];

    /** O Law mostra três de cada vez; um quarto ficaria escondido. */
    private const VISIBLE = 3;

    /** O período mais longo de um aviso. */
    public const MAX_DAYS = 30;

    public function __construct(private readonly PlatformAudit $audit) {}

    public function page(int $perPage): LengthAwarePaginator
    {
        return $this->query()->orderByDesc('notice.id')->paginate($perPage);
    }

    /** Empresas ativas com alguma unidade no Law: as que podem receber um aviso só delas. */
    public function companies(): array
    {
        return DB::table('companies as company')->join('law_units as unit', 'unit.company_id', '=', 'company.id')
            ->where('company.status', 'ativa')->whereNull('company.deleted_at')->whereNotNull('unit.law_organization_id')->whereNotNull('unit.law_unit_id')
            ->groupBy('company.id', 'company.legal_name')->orderBy('company.legal_name')->get(['company.id', 'company.legal_name', DB::raw('COUNT(*) as units')])
            ->map(fn (object $company): array => ['id' => $company->id, 'name' => $company->legal_name, 'units' => (int) $company->units])->all();
    }

    /** @param array{kind: string, message: string, company_id: ?string, starts_at: Carbon, ends_at: Carbon} $data */
    public function publish(array $data, PlatformAdmin $actor, Request $request): array
    {
        abort_if($this->overlapping($data) >= self::VISIBLE, 409, 'Já há três avisos neste período, o máximo que o Law mostra. Encerre um deles ou mude o período.');

        $id = PrefixedUlid::make('LNT');
        DB::transaction(function () use ($id, $data, $actor, $request): void {
            DB::table('law_notices')->insert(['id' => $id, ...$data, 'created_by_platform_admin_id' => $actor->id, 'created_at' => now()]);
            $this->audit->record($actor->id, 'backoffice.law_notice_published', 'law_notice', $id, $data['company_id'],
                after: ['kind' => $data['kind'], 'message' => $data['message'], 'starts_at' => $data['starts_at']->toIso8601String(), 'ends_at' => $data['ends_at']->toIso8601String()], request: $request);
        });
        $this->send($this->find($id));

        return $this->payload($this->find($id));
    }

    public function end(string $id, PlatformAdmin $actor, Request $request): array
    {
        $notice = $this->find($id);
        DB::transaction(function () use ($notice, $actor, $request): void {
            // Condicionada à situação: dois pedidos simultâneos não encerram o mesmo aviso duas vezes.
            $ended = DB::table('law_notices')->where('id', $notice->id)->whereNull('ended_at')->where('ends_at', '>', now())
                ->update(['ends_at' => now(), 'ended_at' => now(), 'ended_by_platform_admin_id' => $actor->id]);
            abort_unless($ended === 1, 409, 'Este aviso já foi encerrado.');
            $this->audit->record($actor->id, 'backoffice.law_notice_ended', 'law_notice', $notice->id, $notice->company_id,
                before: ['ends_at' => $this->instant($notice->ends_at)], after: ['ends_at' => now()->toIso8601String()], request: $request);
        });
        $this->send($this->find($id));

        return $this->payload($this->find($id));
    }

    /** Refaz o envio do que o Law não confirmou, ou do aviso de uma empresa que ligou outra unidade. Falso se algum ficou por enviar. */
    public function sendPending(): bool
    {
        $done = true;
        $pending = $this->query()->where(fn (Builder $scope) => $scope->where('notice.ends_at', '>', now())->orWhere('notice.ended_at', '>', now()->subDays(self::MAX_DAYS)));
        foreach ($pending->orderBy('notice.id')->get() as $notice) {
            $done = $this->send($notice) && $done;
        }

        return $done;
    }

    public function payload(object $notice): array
    {
        return [
            'id' => $notice->id, 'kind' => $notice->kind, 'message' => $notice->message,
            'company' => $notice->company_id === null ? null : ['id' => $notice->company_id, 'name' => $notice->company_name],
            'starts_at' => $this->instant($notice->starts_at), 'ends_at' => $this->instant($notice->ends_at),
            'state' => match (true) {
                Carbon::parse($notice->ends_at, 'UTC')->lte(now()) => 'encerrado',
                Carbon::parse($notice->starts_at, 'UTC')->gt(now()) => 'agendado',
                default => 'no_ar',
            },
            'awaiting_law' => $this->mayBeOnScreen($notice) && $notice->delivered_hash !== $this->hash($this->content($notice)),
            'created_by' => $notice->created_by, 'ended_by' => $notice->ended_by,
        ];
    }

    /** Quantos avisos quem verá este já tem no período: os de todas as empresas e os da sua, contada a que tiver mais. */
    private function overlapping(array $data): int
    {
        $byCompany = DB::table('law_notices')->where('starts_at', '<', $data['ends_at'])->where('ends_at', '>', $data['starts_at'])->whereNull('ended_at')->pluck('company_id')->countBy(fn (?string $company): string => $company ?? '');
        $own = $data['company_id'] === null ? $byCompany->except('')->max() : $byCompany->get($data['company_id']);

        return $byCompany->get('', 0) + (int) $own;
    }

    /** No período, ou encerrado antes da hora: sem a confirmação, o Law mostra o aviso até o fim marcado, no máximo 30 dias. Igual ao filtro de sendPending. */
    private function mayBeOnScreen(object $notice): bool
    {
        return Carbon::parse($notice->ends_at, 'UTC')->gt(now()) || ($notice->ended_at !== null && Carbon::parse($notice->ended_at, 'UTC')->gt(now()->subDays(self::MAX_DAYS)));
    }

    /** Verdadeiro quando o Law já tem este conteúdo, enviado agora ou antes. */
    private function send(object $notice): bool
    {
        $content = $this->content($notice);
        if ($notice->delivered_hash === $this->hash($content)) {
            return true;
        }
        $settings = config('services.law_api');
        if (empty($settings['url']) || empty($settings['issuer']) || empty($settings['projection_secret'])) {
            return false;
        }
        $body = ['issuer' => (string) $settings['issuer'], ...$content];
        $fields = [$body['issuer'], $body['id'], $body['kind'], (string) $body['starts_at'], (string) $body['ends_at'], $body['units'] === null ? '*' : implode(',', $body['units']), $body['message']];
        try {
            $response = Http::timeout(5)->acceptJson()->withHeaders(LawInternalSignature::headers((string) $settings['projection_secret'], self::PATH, $fields))
                ->post(rtrim((string) $settings['url'], '/').self::PATH, $body);
        } catch (ConnectionException $exception) {
            Log::warning('Aviso não entregue: Law inacessível.', ['notice' => $notice->id, 'error' => $exception->getMessage()]);

            return false;
        }
        if (! $response->successful()) {
            Log::warning('Aviso recusado pelo Law.', ['notice' => $notice->id, 'status' => $response->status()]);

            return false;
        }
        DB::table('law_notices')->where('id', $notice->id)->update(['delivered_hash' => $this->hash($content), 'delivered_at' => now()]);

        return true;
    }

    /** O que o Law recebe. O instante vai em milissegundos, e unidades nulas valem para todas. */
    private function content(object $notice): array
    {
        return [
            'id' => $notice->id, 'kind' => $notice->kind,
            'starts_at' => Carbon::parse($notice->starts_at, 'UTC')->getTimestampMs(), 'ends_at' => Carbon::parse($notice->ends_at, 'UTC')->getTimestampMs(),
            'units' => $notice->company_id === null ? null : DB::table('law_units')->where('company_id', $notice->company_id)->whereNotNull('law_organization_id')->whereNotNull('law_unit_id')
                ->orderBy('law_organization_id')->orderBy('law_unit_id')->get(['law_organization_id', 'law_unit_id'])->map(fn (object $unit): string => "{$unit->law_organization_id}/{$unit->law_unit_id}")->all(),
            'message' => $notice->message,
        ];
    }

    private function hash(array $content): string
    {
        return hash('sha256', json_encode($content, JSON_THROW_ON_ERROR));
    }

    private function find(string $id): object
    {
        $notice = $this->query()->where('notice.id', $id)->first();
        abort_unless($notice, 404, 'Aviso não encontrado.');

        return $notice;
    }

    private function query(): Builder
    {
        return DB::table('law_notices as notice')->leftJoin('companies as company', 'company.id', '=', 'notice.company_id')
            ->leftJoin('platform_admins as creator', 'creator.id', '=', 'notice.created_by_platform_admin_id')->leftJoin('platform_admins as ender', 'ender.id', '=', 'notice.ended_by_platform_admin_id')
            ->select('notice.*', 'company.legal_name as company_name', 'creator.name as created_by', 'ender.name as ended_by');
    }

    private function instant(string $value): string
    {
        return Carbon::parse($value, 'UTC')->toIso8601String();
    }
}
