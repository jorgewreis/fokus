<?php

namespace App\Services;

use App\Models\PlatformAdmin;
use App\Support\AuditLabels;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Trilha de auditoria: o que a equipe e as pessoas fizeram, e quem entrou. Rotinas e avisos do Mercado Pago ficam em
 * systemEvents(). Os acessos, com e-mail, IP e navegador, são só do superadministrador; quem não tem
 * platform.audit.view_all vê apenas as ações comerciais.
 */
final class PlatformAuditTrail
{
    /** Origens dos eventos do sistema (REI-792): rotinas internas e o Mercado Pago. */
    public const SYSTEM_ACTORS = ['system', 'gateway'];

    private const ACCESS_ACTIONS = [
        'customer.login_succeeded', 'customer.login_failed', 'customer.logout',
        'backoffice.login_succeeded', 'backoffice.login_failed', 'backoffice.logout',
        'backoffice.mfa_failed', 'backoffice.mfa_requested', 'backoffice.login_origin_locked',
    ];

    private const COMMERCIAL_ACTIONS = ['backoffice.dashboard_%', 'backoffice.compan%', 'backoffice.plan_%', 'backoffice.subscription_%', 'backoffice.voucher_%'];

    private const NO_REASON = 'Não aplicável a esta classe de evento.';

    /** Os dias escolhidos na tela são os da Bahia. */
    private const TIME_ZONE = 'America/Bahia';

    public function seesAccess(PlatformAdmin $admin): bool
    {
        return $admin->role()->where('code', 'superadministrador')->exists();
    }

    /** @param  array{kind?: ?string, q?: ?string, from?: ?string, to?: ?string, result?: ?string, views?: ?bool}  $filters */
    public function query(PlatformAdmin $viewer, array $filters): Builder
    {
        $kind = $filters['kind'] ?? null;
        $term = trim((string) ($filters['q'] ?? ''));
        $query = DB::table('platform_audit_events as event')
            ->leftJoin('platform_admins as admin', 'admin.id', '=', 'event.platform_admin_id')
            ->leftJoin('platform_admins as target_admin', 'target_admin.id', '=', 'event.entity_id')
            ->leftJoin('users as person', 'person.id', '=', 'event.entity_id')
            ->leftJoin('companies as company', 'company.id', '=', 'event.company_id')
            ->whereNotIn('event.actor_type', self::SYSTEM_ACTORS)
            ->where(fn (Builder $kept) => $kept->whereNull('event.expires_at')->orWhere('event.expires_at', '>', now()))
            ->select('event.*', 'admin.name as admin_name', 'admin.email as admin_email', 'target_admin.name as target_admin_name', 'target_admin.email as target_admin_email',
                'person.name as person_name', 'person.email as person_email', 'company.legal_name as company_name')
            ->orderByDesc('event.created_at')->orderByDesc('event.id');

        if ($kind === 'acoes' || ! $this->seesAccess($viewer)) {
            $query->whereNotIn('event.action', self::ACCESS_ACTIONS);
        } elseif ($kind === 'acessos') {
            $query->whereIn('event.action', self::ACCESS_ACTIONS);
        }
        if (! $viewer->hasPermission('platform.audit.view_all')) {
            self::onlyCommercial($query);
        }
        if (! ($filters['views'] ?? false)) {
            $query->where('event.action', 'not like', '%viewed');
        }
        if ($term !== '') {
            self::search($query, ['admin.name', 'target_admin.name', 'person.name', 'company.legal_name'], $term);
        }
        if (isset($filters['result'])) {
            $this->whereFailed($query, $filters['result'] === 'falha');
        }

        return self::betweenDays($query, $filters);
    }

    /** Eventos de rotinas e do Mercado Pago, sem metadados, estados, IP ou navegador. */
    public function systemEvents(array $filters): Builder
    {
        $query = DB::table('platform_audit_events as event')->leftJoin('companies as company', 'company.id', '=', 'event.company_id')
            ->whereIn('event.actor_type', isset($filters['actor_type']) ? [$filters['actor_type']] : self::SYSTEM_ACTORS)
            ->select('event.id', 'event.action', 'event.actor_type', 'event.entity_type', 'event.entity_id', 'event.company_id', 'company.legal_name as company_name', 'event.reason', 'event.origin_channel', 'event.origin_context', 'event.correlation_id', 'event.created_at')
            ->orderByDesc('event.created_at')->orderByDesc('event.id');
        $action = trim(preg_replace('/\p{C}+/u', '', (string) ($filters['action'] ?? '')) ?? '');
        if ($action !== '') {
            self::search($query, ['event.action'], $action);
        }

        return self::betweenDays($query, $filters);
    }

    /** Uma linha da trilha. E-mail, IP e navegador só saem para quem vê os acessos. */
    public function item(object $event, bool $seesAccess): array
    {
        $metadata = json_decode((string) $event->metadata, true) ?: [];
        $access = in_array($event->action, self::ACCESS_ACTIONS, true);

        return [
            'id' => $event->id, 'kind' => $access ? 'acesso' : 'acao', 'title' => AuditLabels::text($event->action),
            'actor' => $event->admin_name ?? $event->person_name ?? $event->target_admin_name ?? $metadata['user_name'] ?? null, 'actor_type' => $event->actor_type,
            'company' => $event->company_name === null ? null : ['id' => $event->company_id, 'name' => $event->company_name],
            'entity_type' => $event->entity_type, 'entity_id' => $event->entity_id,
            'reason' => $event->reason === self::NO_REASON ? null : $event->reason, 'ticket' => $event->support_ticket,
            'changes' => $this->changes($event), 'failed' => $access ? $this->failed($event->action, $metadata) : null,
            'email' => $access && $seesAccess ? ($event->admin_email ?? $event->person_email ?? $event->target_admin_email ?? $metadata['user_email'] ?? null) : null,
            'ip_address' => $seesAccess ? $event->ip_address : null, 'user_agent' => $seesAccess ? $event->user_agent : null,
            'created_at' => Carbon::parse((string) $event->created_at, 'UTC')->toIso8601String(),
        ];
    }

    /** Só as ações que quem tem apenas platform.audit.view_commercial pode ver. */
    public static function onlyCommercial(Builder $query): Builder
    {
        return $query->where(function (Builder $commercial): void {
            foreach (self::COMMERCIAL_ACTIONS as $action) {
                $commercial->orWhere('event.action', 'like', $action);
            }
        });
    }

    /** Trecho digitado nas colunas dadas ou no texto da ação; whereAnyContains trata % e _ como texto. */
    private static function search(Builder $query, array $columns, string $term): void
    {
        $query->where(fn (Builder $match) => $match->where(fn (Builder $text) => $text->whereAnyContains($columns, $term, caseInsensitive: true))->orWhereIn('event.action', AuditLabels::matching($term)));
    }

    /** Dias da tela convertidos no intervalo equivalente em UTC, sem função na coluna. */
    private static function betweenDays(Builder $query, array $filters): Builder
    {
        $day = fn (string $value): Carbon => Carbon::createFromFormat('Y-m-d', $value, self::TIME_ZONE)->startOfDay();

        return $query->when($filters['from'] ?? null, fn (Builder $from, string $value) => $from->where('event.created_at', '>=', $day($value)->utc()))
            ->when($filters['to'] ?? null, fn (Builder $to, string $value) => $to->where('event.created_at', '<', $day($value)->addDay()->utc()));
    }

    /** O resultado gravado prevalece; sem ele, a ação com "failed" ou "locked" é falha. */
    private function failed(string $action, array $metadata): bool
    {
        return isset($metadata['status']) ? $metadata['status'] === 'failed' : str_contains($action, 'failed') || str_contains($action, 'locked');
    }

    /** A mesma regra de failed(), na consulta. */
    private function whereFailed(Builder $query, bool $failed): void
    {
        $refused = array_values(array_filter(self::ACCESS_ACTIONS, fn (string $action): bool => $this->failed($action, [])));
        $query->where(fn (Builder $result) => $result->where('event.metadata->status', $failed ? '=' : '!=', 'failed')
            ->orWhere(fn (Builder $unmarked) => $unmarked->whereNull('event.metadata->status')->whereIn('event.action', $refused, not: ! $failed)));
    }

    /**
     * Só os campos que mudaram. O estado anterior pode trazer a linha inteira da tabela: havendo estado novo, vale o
     * que foi enviado nele.
     *
     * @return list<array{field: string, before: ?string, after: ?string}>
     */
    private function changes(object $event): array
    {
        $before = json_decode((string) $event->before_masked, true) ?: [];
        $after = json_decode((string) $event->after_masked, true) ?: [];
        $text = fn (mixed $value): ?string => $value === null || is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $changes = [];
        foreach (array_diff(array_keys($after ?: $before), ['id', 'version', 'created_at', 'updated_at', 'updated_by']) as $field) {
            if (($before[$field] ?? null) !== ($after[$field] ?? null)) {
                $changes[] = ['field' => (string) $field, 'before' => $text($before[$field] ?? null), 'after' => $text($after[$field] ?? null)];
            }
        }

        return $changes;
    }
}
