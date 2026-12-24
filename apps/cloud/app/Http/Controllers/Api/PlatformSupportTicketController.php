<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawSupportTicketAccesses;
use App\Services\PlatformAudit;
use App\Services\SupportTickets;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Chamados de suporte da página Suporte. */
class PlatformSupportTicketController extends Controller
{
    private const PER_PAGE = 20;

    public function __construct(private readonly SupportTickets $tickets) {}

    public function index(Request $request, LawSupportTicketAccesses $accesses, PlatformAudit $audit): JsonResponse
    {
        $data = $request->validate(['status' => ['nullable', Rule::in([SupportTickets::OPEN, SupportTickets::RESOLVED])], 'page' => ['nullable', 'integer', 'min:1']]);
        $status = $data['status'] ?? SupportTickets::OPEN;
        $page = $this->tickets->page($status, self::PER_PAGE);
        $audit->record($request->user()->id, 'backoffice.support_tickets_viewed', request: $request);

        $account = DB::table('users')->where('platform_admin_id', $request->user()->id)->value('id');
        $rows = collect($page->items());
        $linked = $status === SupportTickets::OPEN ? $rows->filter(fn (object $ticket): bool => $this->tickets->linked($ticket)) : collect();
        $law = $account !== null ? $accesses->forSubject((string) $account, $linked->map(fn (object $ticket): string => SupportTickets::code((int) $ticket->id))->values()->all()) : null;
        $used = collect($law['accesses'] ?? [])->mapWithKeys(fn (array $row): array => [implode('|', [$row['organization_id'], $row['unit_id'], $row['ticket']]) => (int) $row['count']]);

        return response()->json([
            'data' => $rows->map(fn (object $ticket): array => [
                ...$this->tickets->payload($ticket),
                'law_entries' => $law !== null && $linked->contains($ticket)
                    ? $used->get(implode('|', [$ticket->law_organization_id, $ticket->law_unit_code, SupportTickets::code((int) $ticket->id)]), 0) : null,
            ])->values(),
            'meta' => ['current_page' => $page->currentPage(), 'per_page' => $page->perPage(), 'total' => $page->total(), 'last_page' => $page->lastPage()],
            'law' => ['account' => $account !== null, 'limit' => $law['limit'] ?? null],
        ]);
    }

    public function show(Request $request, int $ticket, PlatformAudit $audit): JsonResponse
    {
        $entity = $this->tickets->find($ticket);
        $audit->record($request->user()->id, 'backoffice.support_tickets_viewed', companyId: $entity->company_id, ticket: SupportTickets::code($ticket), request: $request);

        return response()->json([
            'ticket' => [...$this->tickets->payload($entity), 'details' => $entity->details, 'resolution' => $entity->resolution, 'opened_by' => $entity->opened_by, 'resolved_by' => $entity->resolved_by],
            'history' => $this->tickets->history($ticket),
        ]);
    }

    /** Empresas ativas e as unidades delas, para o formulário de abertura. */
    public function companies(): JsonResponse
    {
        $units = DB::table('law_units')->where('status', 'ativo')->orderBy('name')->get(['id', 'company_id', 'name', 'law_organization_id', 'law_unit_id'])->groupBy('company_id');

        return response()->json(['data' => DB::table('companies')->where('status', 'ativa')->whereNull('deleted_at')->orderBy('legal_name')->get(['id', 'legal_name'])
            ->map(fn (object $company): array => [
                'id' => $company->id, 'name' => $company->legal_name,
                'units' => $units->get($company->id, collect())->map(fn (object $unit): array => ['id' => $unit->id, 'name' => $unit->name, 'linked' => $unit->law_organization_id !== null && $unit->law_unit_id !== null])->values(),
            ])]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'company_id' => ['required', 'string', Rule::exists('companies', 'id')->whereNull('deleted_at')],
            'law_unit_id' => ['nullable', 'string', Rule::exists('law_units', 'id')->where('company_id', $request->string('company_id')->toString())],
            'subject' => ['required', 'string', 'min:5', 'max:160'],
            'details' => ['nullable', 'string', 'max:2000'],
        ], ['law_unit_id.exists' => 'A unidade não pertence a esta empresa.']);
        $id = $this->tickets->open($data, $request->user(), $request);

        return $this->ticket($id, 'Chamado '.SupportTickets::code($id).' aberto.', 201);
    }

    public function resolve(Request $request, int $ticket): JsonResponse
    {
        $data = $request->validate(['resolution' => ['required', 'string', 'min:5', 'max:1000']]);
        $this->tickets->resolve($ticket, $data['resolution'], $request->user(), $request);

        return $this->ticket($ticket, 'Chamado '.SupportTickets::code($ticket).' resolvido.');
    }

    public function reopen(Request $request, int $ticket): JsonResponse
    {
        $data = $request->validate(['reason' => ['required', 'string', 'min:5', 'max:1000']]);
        $this->tickets->reopen($ticket, $data['reason'], $request->user(), $request);

        return $this->ticket($ticket, 'Chamado '.SupportTickets::code($ticket).' reaberto.');
    }

    public function lawEntry(Request $request, int $ticket): JsonResponse
    {
        // Os mesmos limites do formulário do Law.
        $data = $request->validate(['reason' => ['required', 'string', 'min:10', 'max:500']]);

        return response()->json(['url' => $this->tickets->lawEntry($ticket, $data['reason'], $request->user(), $request)]);
    }

    private function ticket(int $id, string $message, int $status = 200): JsonResponse
    {
        return response()->json(['message' => $message, 'ticket' => $this->tickets->payload($this->tickets->find($id))], $status);
    }
}
