<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawBeta;
use App\Services\LawSuggestions;
use App\Services\PlatformAudit;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Página Sugestões do Law: triagem do que chega, participantes do beta e as opiniões deles. */
class LawSuggestionController extends Controller
{
    private const PER_PAGE = 20;

    /** O período mais longo de participação no beta. */
    private const BETA_MAX_DAYS = 366;

    public function __construct(private readonly LawSuggestions $suggestions, private readonly LawBeta $beta, private readonly PlatformAudit $audit) {}

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'status' => ['nullable', Rule::in([...LawSuggestions::STATUSES, LawSuggestions::REPEATED])],
            'kind' => ['nullable', Rule::in(LawSuggestions::KINDS)],
            'search' => ['nullable', 'string', 'max:120'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        ['page' => $page, 'counts' => $counts] = $this->suggestions->pageForTeam($filters, self::PER_PAGE);
        $this->viewed($request);

        return response()->json([...$this->paged($page), 'counts' => (object) $counts]);
    }

    public function show(Request $request, int $suggestion): JsonResponse
    {
        $row = $this->suggestions->find($suggestion);
        $this->viewed($request, $row->company_id);

        return response()->json(['suggestion' => $this->suggestions->forTeam($row)]);
    }

    public function decide(Request $request, int $suggestion): JsonResponse
    {
        $published = $request->boolean('published');
        $data = $request->validate([
            'status' => ['required', Rule::in(LawSuggestions::STATUSES)],
            'published' => ['required', 'boolean'],
            'public_title' => [Rule::requiredIf($published), 'nullable', 'string', 'min:5', 'max:120'],
            'public_text' => [Rule::requiredIf($published), 'nullable', 'string', 'min:10', 'max:1000'],
            'reply' => [Rule::requiredIf($request->input('status') === 'rejeitada'), 'nullable', 'string', 'min:10', 'max:1000'],
            'tracker_url' => ['nullable', 'string', 'max:300', 'url:https'],
        ], [
            'public_title.required' => 'Escreva o título público antes de publicar.', 'public_text.required' => 'Escreva o texto público antes de publicar.',
            'reply.required' => 'Diga o motivo da rejeição: quem sugeriu vai lê-lo.', 'reply.min' => 'Escreva ao menos 10 caracteres na resposta.', 'tracker_url.url' => 'O link da tarefa precisa começar com https://.',
        ]);
        // Só o que outras pessoas vão ler passa pela barreira; o texto original continua como chegou.
        $found = LawSuggestions::sensitive($data['public_title'] ?? '', $data['public_text'] ?? '', $data['reply'] ?? '');
        if ($found !== null) {
            throw ValidationException::withMessages(['public_text' => "O texto público ou a resposta traz {$found}. Retire-o antes de salvar."]);
        }

        return response()->json(['suggestion' => $this->suggestions->decide($suggestion, [
            'status' => $data['status'], 'published' => $published, 'public_title' => $data['public_title'] ?? null, 'public_text' => $data['public_text'] ?? null,
            'reply' => $data['reply'] ?? null, 'tracker_url' => $data['tracker_url'] ?? null,
        ], $request->user(), $request)]);
    }

    public function merge(Request $request, int $suggestion): JsonResponse
    {
        $data = $request->validate(['into' => ['required', 'string', 'regex:/^(?:SG-)?\d{1,9}$/i']], ['into.regex' => 'Informe o código da sugestão principal, como SG-0012.']);

        return response()->json(['suggestion' => $this->suggestions->merge($suggestion, (int) preg_replace('/\D/', '', $data['into']), $request->user(), $request)]);
    }

    public function beta(Request $request): JsonResponse
    {
        $request->validate(['page' => ['nullable', 'integer', 'min:1']]);
        $this->viewed($request);

        return response()->json([...$this->paged($this->beta->checkins(self::PER_PAGE)), 'participants' => $this->beta->participants(), 'companies' => $this->beta->companies()]);
    }

    public function startBeta(Request $request): JsonResponse
    {
        $data = $request->validate([
            'company_id' => ['required', 'string', Rule::in(array_column($this->beta->companies(), 'id'))],
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after:starts_on', 'after:'.LawBeta::today()],
        ], ['company_id.in' => 'Esta empresa não tem unidade ligada ao Law.', 'ends_on.after' => 'O fim precisa ser depois do início e de hoje.']);
        if (Carbon::parse($data['starts_on'])->addDays(self::BETA_MAX_DAYS)->lt(Carbon::parse($data['ends_on']))) {
            throw ValidationException::withMessages(['ends_on' => 'O período do beta vai até um ano.']);
        }
        $this->beta->start($data['company_id'], $data['starts_on'], $data['ends_on'], $request->user(), $request);

        return response()->json(['message' => 'Empresa incluída no beta. O Law mostra o destaque em até cinco minutos.'], 201);
    }

    public function endBeta(Request $request, int $participant): JsonResponse
    {
        $this->beta->end($participant, $request->user(), $request);

        return response()->json(['message' => 'Participação encerrada. O Law atualiza em até cinco minutos.']);
    }

    private function viewed(Request $request, ?string $companyId = null): void
    {
        $this->audit->record($request->user()->id, 'backoffice.law_suggestions_viewed', companyId: $companyId, request: $request);
    }

    private function paged(LengthAwarePaginator $page): array
    {
        return ['data' => $page->items(), 'meta' => ['current_page' => $page->currentPage(), 'per_page' => $page->perPage(), 'total' => $page->total(), 'last_page' => $page->lastPage()]];
    }
}
