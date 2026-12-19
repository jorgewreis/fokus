<?php

namespace App\Console\Commands;

use App\Services\LawAccessLifecycle;
use Illuminate\Console\Command;

/** Suspende as lotações do Law com validade vencida, sem tirar o último administrador do setor (REI-845, E1). */
class ExpireLawMemberships extends Command
{
    protected $signature = 'law:expire-memberships';

    protected $description = 'Suspende as lotações do Law com data de término vencida.';

    public function handle(LawAccessLifecycle $lifecycle): int
    {
        $result = $lifecycle->run();
        $this->info("Suspensas: {$result['suspended']} · mantidas (último administrador): {$result['kept']} · projetadas de novo: {$result['reprojected']}.");

        return self::SUCCESS;
    }
}
