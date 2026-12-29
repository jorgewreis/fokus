<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use App\Support\SensitiveText;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Sugestões, problemas e pedidos de quem usa o Law. O Law envia e consulta por credencial de serviço; a equipe decide no
 * backoffice. O que o autor escreveu só ele e a equipe leem: as outras unidades veem o texto público, revisado pela equipe.
 */
final class LawSuggestions
{
    public const KINDS = ['problema', 'melhoria', 'funcionalidade'];

    public const MODULES = ['inicio', 'expedicoes', 'processos', 'pessoas', 'sistema', 'novo', 'geral'];

    public const REPEATED = 'repetida';

    /** Situações que a equipe escolhe. "Repetida" só vem da união com outra sugestão. */
    public const STATUSES = ['recebida', 'em_analise', 'planejada', 'em_desenvolvimento', 'concluida', 'rejeitada'];

    private const CLOSED = ['concluida', 'rejeitada', self::REPEATED];

    private const DAILY_LIMIT = 10;

    /** Por quantos dias o Law recebe uma mudança em cada consulta. Ele avisa uma vez só por revisão. */
    private const NOTIFY_DAYS = 3;

    /** Mudanças por resposta; o Law pede as seguintes até acabar. */
    public const SYNC_PAGE = 200;

    public function __construct(private readonly PlatformAudit $audit) {}

    public static function code(int $id): string
    {
        return sprintf('SG-%04d', $id);
    }

    /** Unidade ativa do Law e conta ativa de quem pede. O Law já autorizou; o Cloud confere que os dois existem aqui. */
    public function actor(array $data): object
    {
        $unit = DB::table('law_units')->where('law_organization_id', $data['organization_id'])->where('law_unit_id', $data['unit_id'])->where('status', 'ativo')->first(['company_id']);
        abort_unless($unit, 404, 'Unidade não encontrada no Fokus Cloud.');
        abort_unless(DB::table('users')->where('id', $data['actor_subject'])->where('status', 'ativa')->exists(), 403, 'Sua conta não está ativa no Fokus Cloud.');

        return (object) ['subject' => $data['actor_subject'], 'company_id' => $unit->company_id, 'organization_id' => $data['organization_id'], 'unit_id' => $data['unit_id']];
    }

    public function create(object $actor, array $data): array
    {
        $existing = DB::table('law_suggestions')->where('request_id', $data['request_id'])->first(['id', 'author_subject']);
        if ($existing === null) {
            abort_if(DB::table('law_suggestions')->where('author_subject', $actor->subject)->where('created_at', '>', now()->subDay())->count() >= self::DAILY_LIMIT, 409,
                'Você já enviou 10 sugestões nas últimas 24 horas. Tente de novo amanhã.');
            DB::table('law_suggestions')->insertOrIgnore([
                'request_id' => $data['request_id'], 'company_id' => $actor->company_id, 'law_organization_id' => $actor->organization_id, 'law_unit_id' => $actor->unit_id,
                'author_subject' => $actor->subject, 'kind' => $data['kind'], 'module' => $data['module'], 'original_title' => $data['title'], 'original_text' => $data['text'],
                'page_path' => $data['page_path'] ?? null, 'app_version' => $data['app_version'] ?? null, 'status' => 'recebida', 'status_at' => now(), 'created_at' => now(),
            ]);
            $existing = DB::table('law_suggestions')->where('request_id', $data['request_id'])->first(['id', 'author_subject']);
        }
        abort_unless($existing && $existing->author_subject === $actor->subject, 409, 'Este envio já foi usado por outra pessoa.');

        return $this->forLaw($this->rows($actor)->where('suggestion.id', $existing->id)->first(), $actor);
    }

    /** @param array{view: string, kind?: ?string, status?: ?string, search?: ?string} $filters */
    public function pageForLaw(object $actor, array $filters, int $perPage): LengthAwarePaginator
    {
        $query = $this->rows($actor);
        if ($filters['view'] === 'minhas') {
            $query->where('suggestion.author_subject', $actor->subject);
        } else {
            $query->whereNotNull('suggestion.published_at')->where('suggestion.status', '!=', self::REPEATED);
        }
        if ($filters['view'] === 'novidades') {
            $query->where('suggestion.status', 'concluida')->orderByDesc('suggestion.concluded_at');
        } elseif ($filters['view'] === 'todas') {
            $query->orderByDesc('votes');
        }
        $query->when($filters['kind'] ?? null, fn (Builder $scope, string $kind) => $scope->where('suggestion.kind', $kind))
            ->when($filters['status'] ?? null, fn (Builder $scope, string $status) => $scope->where('suggestion.status', $status))
            ->when($filters['search'] ?? null, fn (Builder $scope, string $search) => $this->search($scope, $search, $filters['view'] === 'minhas'));

        return $query->orderByDesc('suggestion.id')->paginate($perPage)->through(fn (object $row): array => $this->forLaw($row, $actor));
    }

    /** "Também preciso": um por pessoa, só em sugestão publicada e ainda aberta. O autor já conta como o primeiro. */
    public function vote(object $actor, int $id, bool $wanted): array
    {
        $row = $this->rows($actor)->where('suggestion.id', $id)->whereNotNull('suggestion.published_at')->first();
        abort_unless($row, 404, 'Sugestão não encontrada.');
        abort_if($row->author_subject === $actor->subject, 409, 'A sugestão é sua e já conta com você.');
        abort_if(in_array($row->status, self::CLOSED, true), 409, 'Esta sugestão já foi encerrada.');
        if ($wanted) {
            DB::table('law_suggestion_votes')->insertOrIgnore(['suggestion_id' => $id, 'voter_subject' => $actor->subject, 'law_organization_id' => $actor->organization_id, 'law_unit_id' => $actor->unit_id, 'created_at' => now()]);
        } else {
            DB::table('law_suggestion_votes')->where('suggestion_id', $id)->where('voter_subject', $actor->subject)->delete();
        }

        return $this->forLaw($this->rows($actor)->where('suggestion.id', $id)->first(), $actor);
    }

    /**
     * Mudanças dos últimos dias depois da sugestão indicada, com quem avisar, e se ainda há mais. Quem pediu junto só é avisado da conclusão.
     *
     * @return array{changes: list<array<string, mixed>>, more: bool}
     */
    public function changes(int $after = 0): array
    {
        $rows = DB::table('law_suggestions')->where('revision', '>', 0)->where('notified_from', '>=', now()->subDays(self::NOTIFY_DAYS))->where('id', '>', $after)->orderBy('id')->limit(self::SYNC_PAGE)
            ->get(['id', 'kind', 'status', 'revision', 'author_subject', 'law_organization_id', 'law_unit_id']);
        $voters = DB::table('law_suggestion_votes')->whereIn('suggestion_id', $rows->where('status', 'concluida')->pluck('id'))->get()->groupBy('suggestion_id');
        $person = fn (string $subject, object $row): array => ['subject' => $subject, 'organization_id' => $row->law_organization_id, 'unit_id' => $row->law_unit_id];

        return ['more' => $rows->count() === self::SYNC_PAGE, 'changes' => $rows->map(fn (object $row): array => [
            'id' => (int) $row->id, 'code' => self::code((int) $row->id), 'kind' => $row->kind, 'status' => $row->status, 'revision' => (int) $row->revision,
            'author' => $person($row->author_subject, $row),
            'voters' => ($voters->get($row->id) ?? collect())->map(fn (object $vote): array => $person($vote->voter_subject, $vote))->values()->all(),
        ])->all()];
    }

    /** @return array{page: LengthAwarePaginator, counts: array<string, int>} */
    public function pageForTeam(array $filters, int $perPage): array
    {
        $scope = $this->rows()
            ->when($filters['kind'] ?? null, fn (Builder $query, string $kind) => $query->where('suggestion.kind', $kind))
            ->when($filters['search'] ?? null, fn (Builder $query, string $search) => $this->search($query, $search, true));
        $counts = DB::table('law_suggestions')->groupBy('status')->selectRaw('status, COUNT(*) AS total')->pluck('total', 'status')->map(fn (int|string $total): int => (int) $total)->all();
        $scope->when($filters['status'] ?? null, fn (Builder $query, string $status) => $query->where('suggestion.status', $status));

        return ['page' => $scope->orderByDesc('suggestion.id')->paginate($perPage)->through(fn (object $row): array => $this->forTeam($row)), 'counts' => $counts];
    }

    public function find(int $id): object
    {
        $row = $this->rows()->where('suggestion.id', $id)->first();
        abort_unless($row, 404, 'Sugestão não encontrada.');

        return $row;
    }

    /** @param array{status: string, public_title: ?string, public_text: ?string, published: bool, reply: ?string, tracker_url: ?string} $data */
    public function decide(int $id, array $data, PlatformAdmin $actor, Request $request): array
    {
        DB::transaction(function () use ($id, $data, $actor, $request): void {
            $before = DB::table('law_suggestions')->where('id', $id)->lockForUpdate()->first();
            abort_unless($before, 404, 'Sugestão não encontrada.');
            $statusChanged = $before->status !== $data['status'];
            $values = [
                'status' => $data['status'], 'public_title' => $data['public_title'], 'public_text' => $data['public_text'], 'reply' => $data['reply'], 'tracker_url' => $data['tracker_url'],
                'published_at' => $data['published'] ? ($before->published_at ?? now()) : null, 'merged_into_id' => null, 'handled_by_platform_admin_id' => $actor->id,
                'status_at' => $statusChanged ? now() : $before->status_at,
                'concluded_at' => $data['status'] === 'concluida' ? ($before->concluded_at ?? now()) : null,
            ];
            // Voltar a "recebida" e corrigir o texto público não geram aviso.
            if (($statusChanged && $data['status'] !== 'recebida') || ($before->reply !== $data['reply'] && $data['reply'] !== null)) {
                $values += ['revision' => $before->revision + 1, 'notified_from' => now()];
            }
            DB::table('law_suggestions')->where('id', $id)->update($values);
            // Desfazer a união retira os votos que ela levou. Os de outras ainda unidas à mesma sugestão voltam a contar.
            if ($before->merged_into_id !== null) {
                DB::table('law_suggestion_votes')->where('suggestion_id', $before->merged_into_id)->where('merged_from_id', $id)->delete();
                $into = DB::table('law_suggestions')->where('id', $before->merged_into_id)->first();
                DB::table('law_suggestions')->where('merged_into_id', $into->id)->get()->each(fn (object $other) => $this->carryVotes($other, $into));
            }
            $facts = fn (string $status, bool $published, ?string $reply): array => ['status' => $status, 'published' => $published, 'reply' => $reply];
            $this->audit->record($actor->id, 'backoffice.law_suggestion_decided', 'law_suggestion', (string) $id, $before->company_id,
                before: $facts($before->status, $before->published_at !== null, $before->reply), after: $facts($data['status'], $data['published'], $data['reply']), request: $request);
        });

        return $this->forTeam($this->find($id));
    }

    /** Une à sugestão igual: o autor e quem pediu junto passam a contar nela. */
    public function merge(int $id, int $target, PlatformAdmin $actor, Request $request): array
    {
        abort_if($id === $target, 422, 'Escolha outra sugestão.');
        DB::transaction(function () use ($id, $target, $actor, $request): void {
            $rows = DB::table('law_suggestions')->whereIn('id', [$id, $target])->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $from = $rows->get($id);
            $into = $rows->get($target);
            abort_unless($from && $into, 404, 'Sugestão não encontrada.');
            abort_if($into->status === self::REPEATED, 409, self::code($target).' também é repetida. Una à sugestão principal.');
            abort_if($from->status === self::REPEATED, 409, 'Esta sugestão já foi unida a outra.');
            // As que já estavam unidas a esta seguem para a principal com os próprios votos: separá-las depois retira só os delas.
            DB::table('law_suggestion_votes')->where('suggestion_id', $id)->whereNotNull('merged_from_id')->delete();
            DB::table('law_suggestions')->where('merged_into_id', $id)->get()->prepend($from)->each(fn (object $each) => $this->carryVotes($each, $into));
            DB::table('law_suggestions')->where('merged_into_id', $id)->update(['merged_into_id' => $target]);
            DB::table('law_suggestions')->where('id', $id)->update(['status' => self::REPEATED, 'merged_into_id' => $target, 'published_at' => null, 'concluded_at' => null, 'status_at' => now(),
                'revision' => $from->revision + 1, 'notified_from' => now(), 'handled_by_platform_admin_id' => $actor->id]);
            $this->audit->record($actor->id, 'backoffice.law_suggestion_merged', 'law_suggestion', (string) $id, $from->company_id, before: ['status' => $from->status], after: ['merged_into' => self::code($target)], request: $request);
        });

        return $this->forTeam($this->find($id));
    }

    /** O autor e quem pediu junto passam a contar na sugestão principal, sem tocar no voto que alguém já tinha nela. */
    private function carryVotes(object $from, object $into): void
    {
        $votes = DB::table('law_suggestion_votes')->where('suggestion_id', $from->id)->get()
            ->map(fn (object $vote): array => ['voter_subject' => $vote->voter_subject, 'law_organization_id' => $vote->law_organization_id, 'law_unit_id' => $vote->law_unit_id])
            ->push(['voter_subject' => $from->author_subject, 'law_organization_id' => $from->law_organization_id, 'law_unit_id' => $from->law_unit_id])
            ->reject(fn (array $vote): bool => $vote['voter_subject'] === $into->author_subject);
        DB::table('law_suggestion_votes')->insertOrIgnore($votes->map(fn (array $vote): array => ['suggestion_id' => $into->id, 'merged_from_id' => $from->id, ...$vote, 'created_at' => now()])->values()->all());
    }

    public function forTeam(object $row): array
    {
        return [
            'id' => (int) $row->id, 'code' => self::code((int) $row->id), 'kind' => $row->kind, 'module' => $row->module, 'status' => $row->status, 'votes' => (int) $row->votes,
            'original' => ['title' => $row->original_title, 'text' => $row->original_text], 'public_title' => $row->public_title, 'public_text' => $row->public_text, 'published' => $row->published_at !== null,
            'reply' => $row->reply, 'tracker_url' => $row->tracker_url, 'merged_into' => $row->merged_into_id === null ? null : self::code((int) $row->merged_into_id),
            'author' => $row->author_name, 'unit' => $row->unit_name, 'company' => ['id' => $row->company_id, 'name' => $row->company_name],
            'page_path' => $row->page_path, 'app_version' => $row->app_version, 'created_at' => $this->instant($row->created_at), 'status_at' => $this->instant($row->status_at), 'handled_by' => $row->handled_by,
        ];
    }

    /** O que o Law mostra. Sem unidade nem nome do autor; o texto original só volta para quem o escreveu. */
    private function forLaw(object $row, object $actor): array
    {
        $mine = $row->author_subject === $actor->subject;
        $published = $row->published_at !== null;
        // Última barreira do sigilo: a equipe pode retirar a publicação entre a conferência e a resposta.
        abort_unless($mine || $published, 404, 'Sugestão não encontrada.');

        return [
            'id' => (int) $row->id, 'code' => self::code((int) $row->id), 'kind' => $row->kind, 'module' => $row->module, 'status' => $row->status,
            'title' => $published ? $row->public_title : $row->original_title, 'text' => $published ? $row->public_text : $row->original_text,
            'original' => $mine && $published && [$row->public_title, $row->public_text] !== [$row->original_title, $row->original_text] ? ['title' => $row->original_title, 'text' => $row->original_text] : null,
            'reply' => $row->reply, 'mine' => $mine, 'published' => $published, 'votes' => (int) $row->votes, 'wanted' => (bool) $row->wanted,
            'merged_into' => $row->merged_into_id === null ? null : self::code((int) $row->merged_into_id),
            'created_at' => $this->instant($row->created_at), 'status_at' => $this->instant($row->status_at),
        ];
    }

    private function rows(?object $actor = null): Builder
    {
        return DB::table('law_suggestions as suggestion')
            ->join('companies as company', 'company.id', '=', 'suggestion.company_id')
            ->leftJoin('law_units as unit', fn ($join) => $join->on('unit.law_organization_id', '=', 'suggestion.law_organization_id')->on('unit.law_unit_id', '=', 'suggestion.law_unit_id'))
            ->leftJoin('users as author', 'author.id', '=', 'suggestion.author_subject')
            ->leftJoin('platform_admins as handler', 'handler.id', '=', 'suggestion.handled_by_platform_admin_id')
            ->select(['suggestion.*', 'company.legal_name as company_name', 'unit.name as unit_name', 'author.name as author_name', 'handler.name as handled_by'])
            ->selectSub(DB::table('law_suggestion_votes as vote')->whereColumn('vote.suggestion_id', 'suggestion.id')->selectRaw('COUNT(*) + 1'), 'votes')
            ->selectSub(DB::table('law_suggestion_votes as own')->whereColumn('own.suggestion_id', 'suggestion.id')->where('own.voter_subject', $actor->subject ?? '')->selectRaw('COUNT(*)'), 'wanted');
    }

    /** Qualquer das palavras, para achar parecidas. O texto original só entra na busca de quem pode lê-lo. */
    private function search(Builder $query, string $search, bool $original): void
    {
        if (preg_match('/^\s*(?:SG-?)?0*(\d{1,9})\s*$/i', $search, $code) === 1) {
            $query->where('suggestion.id', (int) $code[1]);

            return;
        }
        $words = Collection::make(preg_split('/[^\p{L}\p{N}]+/u', $search) ?: [])->filter(fn (string $word): bool => mb_strlen($word) >= 3)->unique()->take(6);
        $columns = $original ? ['original_title', 'original_text', 'public_title', 'public_text'] : ['public_title', 'public_text'];
        $query->where(function (Builder $any) use ($words, $columns): void {
            $words->isEmpty() ? $any->whereRaw('1 = 0') : $words->each(fn (string $word) => collect($columns)->each(fn (string $column) => $any->orWhere('suggestion.'.$column, 'like', '%'.addcslashes($word, '%_\\').'%')));
        });
    }

    private function instant(string $value): string
    {
        return Carbon::parse($value, 'UTC')->toIso8601String();
    }

    /** O que há de sigiloso nos textos (número de processo ou CPF), ou nulo. */
    public static function sensitive(string ...$texts): ?string
    {
        return collect($texts)->map(fn (string $text): ?string => SensitiveText::in($text))->first(fn (?string $found): bool => $found !== null);
    }
}
