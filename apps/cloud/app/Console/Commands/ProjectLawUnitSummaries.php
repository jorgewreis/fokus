<?php

namespace App\Console\Commands;

use App\Services\LawUnitSummaryProjection;
use Illuminate\Console\Command;

class ProjectLawUnitSummaries extends Command
{
    protected $signature = 'law:project-unit-summaries';

    protected $description = 'Envia ao Fokus Law os dados da unidade e da assinatura de cada unidade ligada.';

    public function handle(LawUnitSummaryProjection $projection): int
    {
        $this->info('Resumos aceitos pelo Law: '.$projection->all());

        return self::SUCCESS;
    }
}
