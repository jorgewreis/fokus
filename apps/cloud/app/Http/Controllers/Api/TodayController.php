<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\PlatformAudit;
use App\Services\TodayOverview;
use Illuminate\Http\Request;

/** Página Hoje do backoffice. */
class TodayController extends Controller
{
    public function __invoke(Request $request, TodayOverview $today, PlatformAudit $audit)
    {
        $audit->record($request->user()->id, 'backoffice.dashboard_viewed', request: $request);

        return response()->json($today->for($request->user()));
    }
}
