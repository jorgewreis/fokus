<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawBeta;
use App\Services\LawSuggestions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

/** Sugestões e opiniões do beta enviadas e consultadas pelo Law, com credencial de serviço e em nome de quem está usando. */
class LawServiceSuggestionController extends Controller
{
    private const PER_PAGE = 20;

    private const ACTOR = ['organization_id' => ['required', 'string', 'max:64'], 'unit_id' => ['required', 'string', 'max:64'], 'actor_subject' => ['required', 'string', 'max:30']];

    public function __construct(private readonly LawSuggestions $suggestions, private readonly LawBeta $beta) {}

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([...self::ACTOR,
            'view' => ['required', Rule::in(['minhas', 'todas', 'novidades'])],
            'kind' => ['nullable', Rule::in(LawSuggestions::KINDS)],
            'status' => ['nullable', Rule::in(LawSuggestions::STATUSES)],
            'search' => ['nullable', 'string', 'max:120'],
            'page' => ['nullable', 'integer', 'min:1', 'max:1000'],
        ]);
        $page = $this->suggestions->pageForLaw($this->suggestions->actor($data), $data, self::PER_PAGE);

        return response()->json(['data' => $page->items(), 'meta' => ['current_page' => $page->currentPage(), 'total' => $page->total(), 'last_page' => $page->lastPage()]]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([...self::ACTOR,
            'request_id' => ['required', 'uuid'],
            'kind' => ['required', Rule::in(LawSuggestions::KINDS)],
            'module' => ['required', Rule::in(LawSuggestions::MODULES)],
            'title' => ['required', 'string', 'min:5', 'max:120'],
            'text' => ['required', 'string', 'min:10', 'max:2000'],
            'page_path' => ['nullable', 'string', 'max:200'],
            'app_version' => ['nullable', 'string', 'max:64'],
        ]);
        $this->refuseSensitive($data['title'], $data['text']);

        return response()->json(['suggestion' => $this->suggestions->create($this->suggestions->actor($data), $data)], 201);
    }

    public function vote(Request $request): JsonResponse
    {
        $data = $request->validate([...self::ACTOR, 'id' => ['required', 'integer', 'min:1'], 'wanted' => ['required', 'boolean']]);

        return response()->json(['suggestion' => $this->suggestions->vote($this->suggestions->actor($data), (int) $data['id'], $request->boolean('wanted'))]);
    }

    public function checkin(Request $request): Response
    {
        $data = $request->validate([...self::ACTOR, 'request_id' => ['required', 'uuid'], 'rating' => ['required', Rule::in(LawBeta::RATINGS)], 'comment' => ['nullable', 'string', 'max:1000']]);
        $this->refuseSensitive($data['comment'] ?? '');
        $this->beta->checkin($this->suggestions->actor($data), $data);

        return response()->noContent();
    }

    /** O que o Law busca a cada cinco minutos: as mudanças a avisar e as unidades no beta. */
    public function sync(Request $request): JsonResponse
    {
        $data = $request->validate(['after' => ['nullable', 'integer', 'min:0']]);

        return response()->json([...$this->suggestions->changes((int) ($data['after'] ?? 0)), 'beta' => $this->beta->units()]);
    }

    private function refuseSensitive(string ...$texts): void
    {
        $found = LawSuggestions::sensitive(...$texts);
        abort_if($found !== null, 422, "O texto traz {$found}. Retire-o antes de enviar.");
    }
}
