<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\LawBetaApplication;
use App\Models\ProductInterest;
use App\Services\PlatformAudit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;

class ProductInterestBackofficeController extends Controller
{
    public function options(Request $request)
    {
        $request->validate(['q' => ['nullable', 'string', 'max:120'], 'page' => ['nullable', 'integer', 'min:1']]);
        $ready = Schema::hasTable('interest_product_index') && Schema::hasTable('interest_product_index_state')
            && (bool) DB::table('interest_product_index_state')->where('id', 1)->value('ready');
        $catalogAccess = $request->user()->hasPermission('platform.catalog.manage');
        $prefix = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], trim((string) $request->query('q', ''))).'%';
        $pageNumber = (int) $request->query('page', 1);
        $historical = $ready ? DB::table('interest_product_index')->select('product_code as code')->distinct()
            ->whereRaw("product_code LIKE ? ESCAPE '!'", [$prefix])->orderBy('product_code')->simplePaginate(20) : null;
        $catalog = $catalogAccess ? DB::table('products')->select('code', 'name')
            ->whereRaw("code LIKE ? ESCAPE '!'", [$prefix])->orderBy('code')->simplePaginate(20) : null;
        $options = [];
        foreach ($catalog?->items() ?? [] as $product) {
            $options[$product->code] = ['code' => (string) $product->code, 'name' => $product->name];
        }
        foreach ($historical?->items() ?? [] as $product) {
            $options[$product->code] ??= ['code' => (string) $product->code, 'name' => (string) $product->code];
        }

        return response()->json(['products' => array_values($options), 'meta' => [
            'current_page' => $pageNumber, 'has_more' => ($historical?->hasMorePages() ?? false) || ($catalog?->hasMorePages() ?? false),
        ], 'historical_index_ready' => $ready]);
    }

    public function index(Request $request, PlatformAudit $audit)
    {
        $perPage = min(max((int) $request->query('per_page', 15), 1), 100);
        if ($request->query('origin') === 'beta') {
            return $this->betaIndex($request, $audit, $perPage);
        }
        $query = ProductInterest::query()
            ->when($request->query('product'), fn ($builder, $value) => $builder->whereJsonContains('products', $value))
            ->when($request->query('profile'), fn ($builder, $value) => $builder->whereJsonContains('profiles', $value))
            ->when($request->query('status'), fn ($builder, $value) => $builder->where('status', $value))
            ->latest('last_submitted_at');
        $paginator = $query->paginate($perPage);
        $audit->record($request->user()->id, 'backoffice.product_interests_viewed', metadata: ['page' => $paginator->currentPage()], request: $request);

        return response()->json(['data' => $paginator->items(), 'meta' => [
            'current_page' => $paginator->currentPage(), 'last_page' => $paginator->lastPage(),
            'per_page' => $paginator->perPage(), 'total' => $paginator->total(),
        ]]);
    }

    /** Candidaturas ao beta do Fokus Law, no mesmo formato da lista de interesses. */
    private function betaIndex(Request $request, PlatformAudit $audit, int $perPage)
    {
        $product = $request->query('product');
        $paginator = LawBetaApplication::query()
            ->when($product && ! in_array($product, ['law', 'fokus-law'], true), fn ($builder) => $builder->whereRaw('1 = 0'))
            ->when($request->query('profile'), fn ($builder, $value) => $builder->where('profile', $value))
            ->when($request->query('status'), fn ($builder, $value) => $builder->where('status', $value))
            ->latest('beta_terms_accepted_at')->latest('id')
            ->paginate($perPage);
        $audit->record($request->user()->id, 'backoffice.product_interests_viewed', metadata: ['page' => $paginator->currentPage(), 'origin' => 'beta'], request: $request);

        return response()->json(['data' => array_map($this->betaRecord(...), $paginator->items()), 'meta' => [
            'current_page' => $paginator->currentPage(), 'last_page' => $paginator->lastPage(),
            'per_page' => $paginator->perPage(), 'total' => $paginator->total(),
        ]]);
    }

    /** @return array<string, mixed> */
    private function betaRecord(LawBetaApplication $application): array
    {
        return [
            'id' => $application->id,
            'name' => $application->name,
            'email' => $application->email,
            'organization' => $application->organization,
            'products' => ['law'],
            'profiles' => [$application->profile],
            'modules' => $application->modules,
            'main_difficulties' => $application->feedback,
            'request_context' => 'law_beta',
            'source_url' => $application->source_url,
            'status' => $application->status,
            'privacy_version' => $application->privacy_version,
            'consented_at' => $application->privacy_consented_at,
            'last_submitted_at' => $application->beta_terms_accepted_at,
        ];
    }

    public function show(Request $request, string $interest, PlatformAudit $audit)
    {
        if (str_starts_with($interest, 'LBA-')) {
            $application = LawBetaApplication::findOrFail($interest);
            $audit->record($request->user()->id, 'backoffice.product_interest_viewed', 'law_beta_application', $application->id, request: $request);

            return response()->json(['interest' => $this->betaRecord($application)]);
        }

        $record = ProductInterest::findOrFail($interest);
        $audit->record($request->user()->id, 'backoffice.product_interest_viewed', 'product_interest', $record->id, request: $request);

        return response()->json(['interest' => $record]);
    }

    public function update(Request $request, string $interest, PlatformAudit $audit)
    {
        $data = $request->validate(['status' => ['required', Rule::in(['novo', 'contatado', 'qualificado', 'arquivado'])]]);
        $isBeta = str_starts_with($interest, 'LBA-');
        $entity = $isBeta ? LawBetaApplication::findOrFail($interest) : ProductInterest::findOrFail($interest);
        $before = $entity->only(['status']);
        $entity->update($data);
        $audit->record($request->user()->id, 'backoffice.product_interest_status_updated', $isBeta ? 'law_beta_application' : 'product_interest', $entity->id, reason: 'Atualização do interesse de produto', before: $before, after: $data, request: $request);

        return response()->json(['message' => 'Status atualizado.', 'interest' => $isBeta ? $this->betaRecord($entity->fresh()) : $entity->fresh()]);
    }
}
