<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Empresas no beta do Law, com início e fim, e as opiniões que elas mandam. O Law recebe a lista e cuida do destaque e do lembrete. */
final class LawBeta
{
    public const RATINGS = ['ajudando', 'pode_melhorar', 'atrapalhando'];

    private const DAILY_LIMIT = 5;

    /** O dia do beta é o dia civil da Bahia, como os demais prazos do backoffice. */
    private const TIMEZONE = 'America/Bahia';

    public function __construct(private readonly PlatformAudit $audit) {}

    public static function today(): string
    {
        return now(self::TIMEZONE)->toDateString();
    }

    /** Unidades do Law que estão no beta hoje ou que ainda vão entrar. */
    public function units(): array
    {
        return DB::table('law_beta_participants as participant')->join('law_units as unit', 'unit.company_id', '=', 'participant.company_id')
            ->whereNull('participant.ended_at')->where('participant.ends_on', '>=', self::today())->where('unit.status', 'ativo')
            ->whereNotNull('unit.law_organization_id')->whereNotNull('unit.law_unit_id')->orderBy('participant.starts_on')->orderBy('unit.law_unit_id')
            ->get(['unit.law_organization_id', 'unit.law_unit_id', 'participant.starts_on', 'participant.ends_on'])
            ->unique(fn (object $row): string => $row->law_organization_id.'/'.$row->law_unit_id)
            ->map(fn (object $row): array => ['organization_id' => $row->law_organization_id, 'unit_id' => $row->law_unit_id, 'starts_on' => $this->day($row->starts_on), 'ends_on' => $this->day($row->ends_on)])->values()->all();
    }

    /** Um toque já grava a opinião; o comentário, que vem depois com o mesmo identificador, completa a mesma linha. */
    public function checkin(object $actor, array $data): void
    {
        abort_unless($this->active($actor->company_id), 409, 'O período do beta desta unidade terminou.');
        $row = ['rating' => $data['rating'], 'comment' => $data['comment'] ?? null];
        $own = ['request_id' => $data['request_id'], 'author_subject' => $actor->subject];
        if (DB::table('law_beta_checkins')->where($own)->update($row) > 0 || DB::table('law_beta_checkins')->where($own)->exists()) {
            return;
        }
        abort_if(DB::table('law_beta_checkins')->where('author_subject', $actor->subject)->where('created_at', '>', now()->subDay())->count() >= self::DAILY_LIMIT, 409, 'Você já enviou sua opinião hoje. Obrigado!');
        DB::table('law_beta_checkins')->insertOrIgnore([...$own, ...$row, 'company_id' => $actor->company_id, 'law_organization_id' => $actor->organization_id, 'law_unit_id' => $actor->unit_id, 'created_at' => now()]);
    }

    private function active(string $companyId): bool
    {
        return DB::table('law_beta_participants')->where('company_id', $companyId)->whereNull('ended_at')->where('starts_on', '<=', self::today())->where('ends_on', '>=', self::today())->exists();
    }

    public function participants(): array
    {
        return DB::table('law_beta_participants as participant')->join('companies as company', 'company.id', '=', 'participant.company_id')
            ->orderByRaw('participant.ended_at IS NOT NULL')->orderByDesc('participant.ends_on')->limit(200)
            ->get(['participant.*', 'company.legal_name'])
            ->map(fn (object $row): array => [
                'id' => (int) $row->id, 'company' => ['id' => $row->company_id, 'name' => $row->legal_name], 'starts_on' => $this->day($row->starts_on), 'ends_on' => $this->day($row->ends_on),
                'state' => match (true) {
                    $row->ended_at !== null || $this->day($row->ends_on) < self::today() => 'encerrado',
                    $this->day($row->starts_on) > self::today() => 'agendado',
                    default => 'ativo',
                },
            ])->all();
    }

    /** Empresas com unidade ligada ao Law. Sem a ligação, não há onde mostrar o destaque nem o lembrete. */
    public function companies(): array
    {
        return DB::table('companies as company')->join('law_units as unit', 'unit.company_id', '=', 'company.id')->where('company.status', 'ativa')->whereNull('company.deleted_at')
            ->whereNotNull('unit.law_organization_id')->whereNotNull('unit.law_unit_id')->groupBy('company.id', 'company.legal_name')->orderBy('company.legal_name')
            ->get(['company.id', 'company.legal_name'])->map(fn (object $company): array => ['id' => $company->id, 'name' => $company->legal_name])->all();
    }

    public function start(string $companyId, string $startsOn, string $endsOn, PlatformAdmin $actor, Request $request): void
    {
        DB::transaction(function () use ($companyId, $startsOn, $endsOn, $actor, $request): void {
            DB::table('companies')->where('id', $companyId)->lockForUpdate()->first(['id']);
            abort_if(DB::table('law_beta_participants')->where('company_id', $companyId)->whereNull('ended_at')->where('ends_on', '>=', self::today())->exists(), 409, 'Esta empresa já está no beta. Encerre o período atual para começar outro.');
            $id = DB::table('law_beta_participants')->insertGetId(['company_id' => $companyId, 'starts_on' => $startsOn, 'ends_on' => $endsOn, 'created_by_platform_admin_id' => $actor->id, 'created_at' => now()]);
            $this->audit->record($actor->id, 'backoffice.law_beta_started', 'law_beta_participant', (string) $id, $companyId, after: ['starts_on' => $startsOn, 'ends_on' => $endsOn], request: $request);
        });
    }

    public function end(int $id, PlatformAdmin $actor, Request $request): void
    {
        DB::transaction(function () use ($id, $actor, $request): void {
            $row = DB::table('law_beta_participants')->where('id', $id)->lockForUpdate()->first();
            abort_unless($row, 404, 'Participante não encontrado.');
            abort_if($row->ended_at !== null, 409, 'Este período já foi encerrado.');
            DB::table('law_beta_participants')->where('id', $id)->update(['ended_at' => now(), 'ended_by_platform_admin_id' => $actor->id]);
            $this->audit->record($actor->id, 'backoffice.law_beta_ended', 'law_beta_participant', (string) $id, $row->company_id, before: ['ends_on' => $this->day($row->ends_on)], request: $request);
        });
    }

    public function checkins(int $perPage): LengthAwarePaginator
    {
        return DB::table('law_beta_checkins as checkin')->join('companies as company', 'company.id', '=', 'checkin.company_id')->leftJoin('users as author', 'author.id', '=', 'checkin.author_subject')
            ->orderByDesc('checkin.id')->select(['checkin.*', 'company.legal_name', 'author.name as author_name'])->paginate($perPage)
            ->through(fn (object $row): array => ['id' => (int) $row->id, 'rating' => $row->rating, 'comment' => $row->comment, 'author' => $row->author_name, 'company' => ['id' => $row->company_id, 'name' => $row->legal_name],
                'created_at' => Carbon::parse($row->created_at, 'UTC')->toIso8601String()]);
    }

    private function day(string $value): string
    {
        return substr($value, 0, 10);
    }
}
