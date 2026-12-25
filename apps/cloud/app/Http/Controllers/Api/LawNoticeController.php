<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawNotices;
use App\Services\PlatformAudit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Página Avisos no Law: a faixa que aparece no topo de todas as telas do Fokus Law. */
class LawNoticeController extends Controller
{
    private const PER_PAGE = 20;

    /** O fuso em que a equipe digita e lê os horários do backoffice. */
    private const TIMEZONE = 'America/Bahia';

    public function __construct(private readonly LawNotices $notices) {}

    public function index(Request $request, PlatformAudit $audit): JsonResponse
    {
        $request->validate(['page' => ['nullable', 'integer', 'min:1']]);
        $page = $this->notices->page(self::PER_PAGE);
        $audit->record($request->user()->id, 'backoffice.law_notices_viewed', request: $request);

        return response()->json([
            'data' => collect($page->items())->map(fn (object $notice): array => $this->notices->payload($notice))->values(),
            'meta' => ['current_page' => $page->currentPage(), 'per_page' => $page->perPage(), 'total' => $page->total(), 'last_page' => $page->lastPage()],
        ]);
    }

    public function companies(): JsonResponse
    {
        return response()->json(['data' => $this->notices->companies()]);
    }

    public function store(Request $request): JsonResponse
    {
        // A faixa tem uma linha de texto: quebras e espaços repetidos viram um espaço só.
        $request->merge(['message' => is_string($request->input('message')) ? Str::squish($request->input('message')) : null]);
        $data = $request->validate([
            'kind' => ['required', Rule::in(LawNotices::KINDS)],
            'message' => ['required', 'string', 'min:10', 'max:240', 'not_regex:/[\p{Cc}\x{2028}\x{2029}]/u'],
            'company_id' => ['nullable', 'string', Rule::in(array_column($this->notices->companies(), 'id'))],
            'starts_at' => ['nullable', 'date_format:Y-m-d\TH:i'],
            'ends_at' => ['required', 'date_format:Y-m-d\TH:i'],
        ], ['company_id.in' => 'Esta empresa não tem unidade ligada ao Law.', 'message.min' => 'Escreva ao menos 10 caracteres.', 'message.max' => 'O texto passa de 240 caracteres.', 'ends_at.required' => 'Diga até quando o aviso fica no ar.']);

        $starts = isset($data['starts_at']) ? $this->instant($data['starts_at'])->max(now()->startOfSecond()) : now()->startOfSecond();
        $ends = $this->instant($data['ends_at']);
        $error = match (true) {
            $ends->lte($starts) => 'O fim precisa ser depois do início.',
            $ends->gt($starts->copy()->addDays(LawNotices::MAX_DAYS)) => 'Um aviso fica no ar por até 30 dias.',
            default => null,
        };
        if ($error !== null) {
            throw ValidationException::withMessages(['ends_at' => $error]);
        }

        $notice = $this->notices->publish([
            'kind' => $data['kind'], 'message' => $data['message'], 'company_id' => $data['company_id'] ?? null, 'starts_at' => $starts, 'ends_at' => $ends,
        ], $request->user(), $request);

        return response()->json(['notice' => $notice], 201);
    }

    public function end(Request $request, string $notice): JsonResponse
    {
        return response()->json(['notice' => $this->notices->end($notice, $request->user(), $request)]);
    }

    private function instant(string $value): Carbon
    {
        return Carbon::createFromFormat('!Y-m-d\TH:i', $value, self::TIMEZONE)->utc();
    }
}
