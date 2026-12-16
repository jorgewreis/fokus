<?php

namespace App\Console\Commands;

use App\Services\LawAccessLifecycle;
use App\Services\LawAccessReviews;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;

/** Abre as revisões semestrais de acesso e escala as atrasadas (REI-845, E4). */
class RunLawAccessReviews extends Command
{
    protected $signature = 'law:access-reviews';

    protected $description = 'Abre a revisão semestral de acessos de cada setor e escala as que passaram do prazo.';

    public function handle(LawAccessReviews $reviews, LawAccessLifecycle $lifecycle): int
    {
        $result = $reviews->run(CarbonImmutable::parse($lifecycle->today()));
        $this->info("Revisões abertas: {$result['opened']} · escaladas: {$result['escalated']}.");

        return self::SUCCESS;
    }
}
