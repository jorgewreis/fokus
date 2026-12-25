<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Chamados de suporte registrados no Cloud, por empresa e, quando houver, por unidade do Fokus Law. */
class SupportTickets
{
    public const OPEN = 'aberto';

    public const RESOLVED = 'resolvido';

    public function __construct(private readonly PlatformAudit $audit, private readonly AuditSanitizer $sanitizer) {}

    public static function code(int $id): string
    {
        return sprintf('CH-%04d', $id);
    }

    public function page(string $status, int $perPage): LengthAwarePaginator
    {
        return $this->query()->where('ticket.status', $status)->orderByDesc('ticket.id')->paginate($perPage);
    }

    /** @return array{open: int, tickets: list<array{id: int, code: string, subject: string, unit: ?string, opened_at: string}>} */
    public function openForCompany(string $companyId, int $limit = 5): array
    {
        $open = $this->query()->where('ticket.company_id', $companyId)->where('ticket.status', self::OPEN);

        return [
            'open' => (clone $open)->count(),
            'tickets' => $open->orderByDesc('ticket.id')->limit($limit)->get()->map(fn (object $ticket): array => [
                'id' => (int) $ticket->id, 'code' => self::code((int) $ticket->id), 'subject' => $ticket->subject, 'unit' => $ticket->unit_name, 'opened_at' => $this->instant($ticket->opened_at),
            ])->all(),
            // O chamado aberto mais recente de cada unidade, por onde a ficha oferece a entrada no Law.
            'by_unit' => (object) DB::table('support_tickets')->where('company_id', $companyId)->where('status', self::OPEN)->whereNotNull('law_unit_id')
                ->groupBy('law_unit_id')->selectRaw('law_unit_id, MAX(id) AS id')->pluck('id', 'law_unit_id')->map(fn (int|string $id): int => (int) $id)->all(),
        ];
    }

    /** A conta de suporte no Law é a conta com segundo fator vinculada ao administrador (ADR-0003). */
    public function hasLawAccount(PlatformAdmin $admin): bool
    {
        return DB::table('users')->where('platform_admin_id', $admin->id)->exists();
    }

    public function find(int $id): object
    {
        $ticket = $this->query()->where('ticket.id', $id)->first();
        abort_unless($ticket, 404, 'Chamado não encontrado.');

        return $ticket;
    }

    /** Assunto e descrição são texto livre: documento, senha ou e-mail digitados ali não são guardados. */
    public function open(array $data, PlatformAdmin $actor, Request $request): int
    {
        return DB::transaction(function () use ($data, $actor, $request): int {
            $id = DB::table('support_tickets')->insertGetId([
                'company_id' => $data['company_id'], 'law_unit_id' => $data['law_unit_id'] ?? null,
                'subject' => $this->clean($data['subject'], 160), 'details' => isset($data['details']) ? $this->clean($data['details'], 2000) : null,
                'status' => self::OPEN, 'opened_by_platform_admin_id' => $actor->id, 'opened_at' => now(),
            ]);
            $this->record($id, 'opened', $data['company_id'], $actor, $request, after: ['status' => self::OPEN, 'law_unit_id' => $data['law_unit_id'] ?? null]);

            return $id;
        });
    }

    public function resolve(int $id, string $resolution, PlatformAdmin $actor, Request $request): void
    {
        $this->move($id, self::OPEN, self::RESOLVED, 'resolved', $resolution, $actor, $request, [
            'resolution' => $this->clean($resolution, 1000), 'resolved_at' => now(), 'resolved_by_platform_admin_id' => $actor->id,
        ]);
    }

    public function reopen(int $id, string $reason, PlatformAdmin $actor, Request $request): void
    {
        $this->move($id, self::RESOLVED, self::OPEN, 'reopened', $reason, $actor, $request, [
            'resolution' => null, 'resolved_at' => null, 'resolved_by_platform_admin_id' => null,
        ]);
    }

    /** Registra o motivo e devolve o endereço da entrada de suporte do Law, já com a unidade e o chamado. */
    public function lawEntry(int $id, string $reason, PlatformAdmin $actor, Request $request): string
    {
        $ticket = $this->find($id);
        abort_unless($ticket->status === self::OPEN, 409, 'Este chamado já foi resolvido. Reabra-o para entrar no Fokus Law.');
        abort_unless($this->linked($ticket), 422, 'Este chamado não tem uma unidade ligada ao Fokus Law.');
        abort_unless($this->hasLawAccount($actor), 422, 'Sua conta do backoffice não tem uma conta de suporte no Fokus Law. O vínculo é feito em Administradores.');
        $origin = $this->lawOrigin();
        abort_unless($origin !== null, 503, 'O endereço do Fokus Law não está configurado neste ambiente.');
        $this->record($id, 'law_entry', $ticket->company_id, $actor, $request, $reason, metadata: ['law_unit_id' => $ticket->unit_id]);

        // No fragmento, que o navegador não envia ao servidor: o motivo não para em registro de acesso.
        return $origin.'/auth/support#'.http_build_query([
            'organizationId' => $ticket->law_organization_id, 'unitId' => $ticket->law_unit_code, 'ticket' => self::code($id), 'reason' => $reason,
        ], '', '&', PHP_QUERY_RFC3986);
    }

    /** O que aconteceu com o chamado, do mais recente ao mais antigo. */
    public function history(int $id): array
    {
        return DB::table('platform_audit_events as event')->leftJoin('platform_admins as admin', 'admin.id', '=', 'event.platform_admin_id')
            ->where('event.entity_type', 'support_ticket')->where('event.entity_id', (string) $id)
            ->orderByDesc('event.created_at')->orderByDesc('event.id')->limit(30)
            ->get(['event.id', 'event.action', 'event.reason', 'event.created_at', 'admin.name as actor_name'])
            ->map(fn (object $event): array => [
                'id' => $event->id, 'action' => $event->action, 'actor_name' => $event->actor_name, 'created_at' => $this->instant($event->created_at),
                'reason' => $event->action === 'backoffice.support_ticket_opened' ? null : $event->reason,
            ])->all();
    }

    public function linked(object $ticket): bool
    {
        return $ticket->law_organization_id !== null && $ticket->law_unit_code !== null;
    }

    public function payload(object $ticket): array
    {
        return [
            'id' => (int) $ticket->id, 'code' => self::code((int) $ticket->id), 'subject' => $ticket->subject, 'status' => $ticket->status,
            'company' => ['id' => $ticket->company_id, 'name' => $ticket->company_name],
            'unit' => $ticket->unit_id === null ? null : ['id' => $ticket->unit_id, 'name' => $ticket->unit_name, 'linked' => $this->linked($ticket)],
            'opened_at' => $this->instant($ticket->opened_at), 'resolved_at' => $this->instant($ticket->resolved_at),
        ];
    }

    private function move(int $id, string $from, string $to, string $event, string $reason, PlatformAdmin $actor, Request $request, array $changes): void
    {
        DB::transaction(function () use ($id, $from, $to, $event, $reason, $actor, $request, $changes): void {
            $ticket = $this->find($id);
            // Condicionada à situação anterior: dois envios simultâneos não fazem a mesma mudança duas vezes.
            $moved = DB::table('support_tickets')->where('id', $id)->where('status', $from)->update(['status' => $to, ...$changes]);
            abort_unless($moved === 1, 409, $to === self::RESOLVED ? 'Este chamado já foi resolvido.' : 'Este chamado já está aberto.');
            $this->record($id, $event, $ticket->company_id, $actor, $request, $reason, ['status' => $from], ['status' => $to]);
        });
    }

    private function record(int $id, string $event, string $companyId, PlatformAdmin $actor, Request $request, ?string $reason = null, ?array $before = null, ?array $after = null, ?array $metadata = null): void
    {
        $this->audit->record($actor->id, 'backoffice.support_ticket_'.$event, 'support_ticket', (string) $id, $companyId, $reason, self::code($id), $metadata, $before, $after, $request);
    }

    private function query(): Builder
    {
        return DB::table('support_tickets as ticket')
            ->join('companies as company', 'company.id', '=', 'ticket.company_id')
            ->leftJoin('law_units as unit', 'unit.id', '=', 'ticket.law_unit_id')
            ->leftJoin('platform_admins as opener', 'opener.id', '=', 'ticket.opened_by_platform_admin_id')
            ->leftJoin('platform_admins as resolver', 'resolver.id', '=', 'ticket.resolved_by_platform_admin_id')
            ->select('ticket.id', 'ticket.company_id', 'ticket.subject', 'ticket.details', 'ticket.status', 'ticket.resolution', 'ticket.opened_at', 'ticket.resolved_at',
                'company.legal_name as company_name', 'unit.id as unit_id', 'unit.name as unit_name', 'unit.law_organization_id', 'unit.law_unit_id as law_unit_code',
                'opener.name as opened_by', 'resolver.name as resolved_by');
    }

    private function clean(string $text, int $length): string
    {
        return mb_substr($this->sanitizer->sanitizeText($text), 0, $length);
    }

    private function instant(?string $value): ?string
    {
        return $value === null ? null : Carbon::parse($value, 'UTC')->toIso8601String();
    }

    /** O Law recebe o retorno do login na própria origem, então o endereço dele já está na configuração do OIDC. */
    private function lawOrigin(): ?string
    {
        $url = parse_url((string) config('services.fokus_oidc.redirect_uri'));

        return isset($url['scheme'], $url['host']) ? $url['scheme'].'://'.$url['host'].(isset($url['port']) ? ':'.$url['port'] : '') : null;
    }
}
