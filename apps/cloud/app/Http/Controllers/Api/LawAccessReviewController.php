<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\LawAccessReviews;
use App\Services\LawAuthorizationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Revisão semestral de acessos do Law no portal (REI-845, E4). */
class LawAccessReviewController extends Controller
{
    public function index(Request $request, LawAuthorizationService $authorization)
    {
        $unitId = $request->query('law_unit_id') ?: $authorization->activeUnitId($request);
        abort_unless($unitId, 422, 'Selecione um setor.');
        $authorization->authorize($request, 'law.users.manage', (string) $unitId);
        $reviews = DB::table('law_access_reviews')->where('company_id', $request->attributes->get('active_company_id'))->where('law_unit_id', $unitId)
            ->orderByDesc('period')->limit(12)->get(['id', 'period', 'status', 'due_on', 'escalated_at', 'closed_at']);

        return response()->json(['data' => $reviews]);
    }

    public function show(Request $request, string $review, LawAuthorizationService $authorization)
    {
        $current = $this->review($request, $review, $authorization);

        return response()->json(['data' => ['review' => $current, 'items' => $this->items($current->id)]]);
    }

    public function decide(Request $request, string $review, string $item, LawAuthorizationService $authorization, LawAccessReviews $reviews)
    {
        $data = $request->validate([
            'decision' => ['required', Rule::in(LawAccessReviews::DECISIONS)],
            'law_access_role_id' => ['nullable', 'string', 'size:30'], 'note' => ['nullable', 'string', 'max:500'],
        ]);
        $current = $this->review($request, $review, $authorization);
        $row = DB::table('law_access_review_items')->where('id', $item)->where('review_id', $current->id)->first();
        abort_unless($row, 404, 'Item da revisão não encontrado.');
        $reviews->decide($request, $current, $row, $data['decision'], $data['law_access_role_id'] ?? null, $data['note'] ?? null);

        return response()->json(['message' => 'Decisão registrada.']);
    }

    public function export(Request $request, string $review, LawAuthorizationService $authorization)
    {
        $current = $this->review($request, $review, $authorization);
        $escape = static fn (?string $value): string => '"'.str_replace('"', '""', preg_replace('/^[=+\-@\t\r]/', "'$0", (string) $value) ?? '').'"';
        $lines = ['"Pessoa";"Perfil";"Perfil elevado";"Decisão";"Decidido em"'];
        foreach ($this->items($current->id) as $row) {
            $lines[] = implode(';', [$escape($row->person_name), $escape($row->role_code), $escape($row->elevated ? 'sim' : 'não'),
                $escape($row->decision ?? 'pendente'), $escape($row->decided_at)]);
        }

        return response("\u{FEFF}".implode("\r\n", $lines)."\r\n", 200, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="revisao-de-acessos-'.$current->period.'.csv"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    private function review(Request $request, string $id, LawAuthorizationService $authorization): object
    {
        $review = DB::table('law_access_reviews')->where('id', $id)->where('company_id', $request->attributes->get('active_company_id'))->first();
        abort_unless($review, 404, 'Revisão não encontrada.');
        $authorization->authorize($request, 'law.users.manage', (string) $review->law_unit_id);

        return $review;
    }

    private function items(string $reviewId)
    {
        return DB::table('law_access_review_items as item')
            ->join('company_memberships as membership', 'membership.id', '=', 'item.company_membership_id')
            ->join('users', 'users.id', '=', 'membership.user_id')
            ->where('item.review_id', $reviewId)->orderBy('users.name')
            ->get(['item.id', 'item.role_code', 'item.elevated', 'item.decision', 'item.decided_at', 'users.name as person_name']);
    }
}
