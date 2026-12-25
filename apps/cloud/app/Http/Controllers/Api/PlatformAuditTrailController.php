<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PlatformAdmin;
use App\Services\PlatformAudit;
use App\Services\PlatformAuditTrail;
use App\Support\AuditLabels;
use App\Support\Csv;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/** Trilha de auditoria, com exportação, e eventos do sistema. Só leitura. */
class PlatformAuditTrailController extends Controller
{
    private const EXPORT_LIMIT = 5000;

    public function __construct(private readonly PlatformAuditTrail $trail) {}

    public function index(Request $request)
    {
        $filters = $this->filters($request);
        $seesAccess = $this->trail->seesAccess($request->user());
        $events = $this->trail->query($request->user(), $filters)->paginate($this->perPage($request));

        return response()->json([
            'data' => array_map(fn (object $event): array => $this->trail->item($event, $seesAccess), $events->items()),
            'meta' => $this->meta($events), 'sees_access' => $seesAccess,
        ]);
    }

    public function export(Request $request, PlatformAudit $audit)
    {
        $filters = $this->filters($request);
        /** @var PlatformAdmin $viewer */
        $viewer = $request->user();
        $seesAccess = $this->trail->seesAccess($viewer);
        $rows = $this->trail->query($viewer, $filters)->limit(self::EXPORT_LIMIT)->get()->map(function (object $event) use ($seesAccess): array {
            $item = $this->trail->item($event, $seesAccess);
            $row = [
                Carbon::parse($item['created_at'])->setTimezone('America/Bahia')->format('d/m/Y H:i'), $item['actor'], $item['title'], $item['company']['name'] ?? '', $item['reason'], $item['ticket'],
                match ($item['failed']) {
                    true => 'Falha', false => 'Sucesso', null => ''
                },
            ];

            return $seesAccess ? [...$row, $item['email'], $item['ip_address']] : $row;
        });
        // Só os nomes dos filtros: o que foi digitado na busca pode ser o nome de uma pessoa.
        $audit->record($viewer->id, 'backoffice.audit_trail_exported', metadata: ['filters' => array_keys(array_filter($filters)), 'rows' => $rows->count()], request: $request);

        return Csv::download('trilha-de-auditoria', ['Data e hora', 'Quem', 'O que aconteceu', 'Empresa', 'Motivo', 'Chamado', 'Resultado', ...($seesAccess ? ['E-mail', 'Endereço IP'] : [])], $rows);
    }

    public function systemEvents(Request $request)
    {
        $filters = $request->validate([
            'actor_type' => ['nullable', Rule::in(PlatformAuditTrail::SYSTEM_ACTORS)],
            'action' => ['nullable', 'string', 'max:100'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        $events = $this->trail->systemEvents($filters)->paginate($this->perPage($request), page: max((int) $request->input('page', 1), 1));

        return response()->json([
            'data' => array_map(fn (object $event): array => [...(array) $event, 'title' => AuditLabels::text($event->action), 'created_at' => Carbon::parse((string) $event->created_at, 'UTC')->toIso8601String()], $events->items()),
            'meta' => $this->meta($events),
        ]);
    }

    private function filters(Request $request): array
    {
        $filters = $request->validate([
            'kind' => ['nullable', Rule::in(['acoes', 'acessos'])],
            'q' => ['nullable', 'string', 'max:150'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'result' => ['nullable', Rule::in(['sucesso', 'falha']), 'prohibited_unless:kind,acessos'],
            'views' => ['nullable', 'boolean'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        abort_if(($filters['kind'] ?? null) === 'acessos' && ! $this->trail->seesAccess($request->user()), 403, 'Somente o superadministrador consulta os acessos.');

        return array_diff_key($filters, ['page' => true]);
    }

    private function perPage(Request $request): int
    {
        return min(max((int) $request->input('per_page', 20), 1), 100);
    }

    private function meta(LengthAwarePaginator $events): array
    {
        return ['total' => $events->total(), 'current_page' => $events->currentPage(), 'per_page' => $events->perPage(), 'last_page' => $events->lastPage()];
    }
}
