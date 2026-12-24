<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\BillingQueue;
use App\Services\PlatformAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/** Fila de trabalho da cobrança e a sua exportação. Cada tipo de item exige a permissão da lista que ele resume. */
class BillingQueueController extends Controller
{
    private const EXPORT_LIMIT = 5000;

    public function __construct(private readonly BillingQueue $queue, private readonly PlatformAudit $audit) {}

    public function index(Request $request)
    {
        [$allowed, $kinds, $term] = $this->filters($request);
        $counts = $allowed ? $this->queue->counts($allowed, $term) : [];
        $page = $kinds ? $this->queue->ordered($kinds, $term)->paginate(20) : null;
        $this->audit->record($request->user()->id, 'backoffice.billing_queue_viewed', request: $request);

        return response()->json([
            'summary' => $this->queue->summary($allowed),
            'counts' => (object) $counts,
            'data' => $page ? $this->queue->items(collect($page->items())) : [],
            'meta' => ['total' => $page?->total() ?? 0, 'current_page' => $page?->currentPage() ?? 1, 'per_page' => 20, 'last_page' => $page?->lastPage() ?? 1],
        ]);
    }

    public function export(Request $request)
    {
        [, $kinds, $term] = $this->filters($request);
        $rows = $kinds ? $this->queue->ordered($kinds, $term)->limit(self::EXPORT_LIMIT)->get() : collect();
        $lines = [implode(';', ['Empresa', 'Produto', 'Plano', 'O que houve', 'Detalhe', 'Data', 'Valor (R$)', 'Efeito no Law', 'Até'])];
        $date = fn (?string $value): string => $value ? Carbon::parse($value)->setTimezone('America/Bahia')->format('d/m/Y') : '';
        foreach ($rows->chunk(500) as $chunk) {
            foreach ($this->queue->items($chunk->values()) as $item) {
                $lines[] = implode(';', array_map($this->cell(...), [
                    $item['company_name'], $item['product_name'], $item['plan_name'], $item['title'], $item['note'], $date($item['at']),
                    $item['amount'] === null ? '' : number_format($item['amount'], 2, ',', ''), $item['law']['effect'] ?? 'Nenhum', $date($item['law']['until'] ?? null),
                ]));
            }
        }
        $this->audit->record($request->user()->id, 'backoffice.billing_queue_exported', metadata: ['kinds' => $kinds, 'filtered' => $term !== '', 'rows' => $rows->count()], request: $request);

        return response("\u{FEFF}".implode("\r\n", $lines)."\r\n", 200, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="cobranca-'.now('America/Bahia')->toDateString().'.csv"',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    /** @return array{list<string>, list<string>, string} tipos que o perfil consulta, tipos pedidos e busca */
    private function filters(Request $request): array
    {
        $data = $request->validate([
            'kind' => ['nullable', Rule::in(array_keys(BillingQueue::PERMISSIONS))],
            'q' => ['nullable', 'string', 'max:150'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $allowed = array_keys(array_filter(BillingQueue::PERMISSIONS, fn (string $permission): bool => $request->user()->hasPermission($permission)));
        $kind = $data['kind'] ?? null;
        abort_if($kind !== null && ! in_array($kind, $allowed, true), 403, 'O seu perfil não consulta este tipo de item.');

        return [$allowed, $kind === null ? $allowed : [$kind], trim((string) ($data['q'] ?? ''))];
    }

    /** Aspas em tudo e apóstrofo antes de =, +, - ou @, para a planilha não executar o texto como fórmula. */
    private function cell(?string $value): string
    {
        $text = (string) $value;
        if (preg_match('/^[=+\-@\t\r]/', $text)) {
            $text = "'".$text;
        }

        return '"'.str_replace('"', '""', $text).'"';
    }
}
