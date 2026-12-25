<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\CatalogReview;
use App\Services\PlatformAudit;
use Illuminate\Http\Request;

/** Leituras da área Catálogo: módulos por plano, próxima publicação, comparação de versões e alcance de um item. */
class CatalogReviewController extends Controller
{
    public function __construct(private readonly CatalogReview $review) {}

    public function show(Request $request, PlatformAudit $audit)
    {
        $data = $request->validate(['product' => ['nullable', 'string', 'max:64']]);
        $review = $this->review->review($data['product'] ?? null);
        $audit->record($request->user()->id, 'backoffice.catalog_review_viewed', 'product', $review['product']['id'], request: $request);

        return response()->json($review);
    }

    public function compare(Request $request, string $product)
    {
        $data = $request->validate([
            'from' => ['required', 'integer', 'min:1'],
            'to' => ['required', 'regex:/^([1-9][0-9]{0,8}|rascunho)$/'],
        ]);

        return response()->json($this->review->compare($product, (int) $data['from'], $data['to'] === 'rascunho' ? null : (int) $data['to']));
    }

    public function impact(string $type, string $id)
    {
        return response()->json($this->review->impact($type, $id));
    }
}
