<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class LinkLawUnitToLaw extends Command
{
    protected $signature = 'fokus:law-units:link {unit : Id do setor no Cloud (LUN-...)} {organization : Organização no Law} {law-unit : Unidade no Law}';

    protected $description = 'Vincula um setor do Cloud à organização e à unidade do Fokus Law, para a projeção de lotação.';

    public function handle(): int
    {
        $updated = DB::table('law_units')->where('id', $this->argument('unit'))->update([
            'law_organization_id' => $this->argument('organization'),
            'law_unit_id' => $this->argument('law-unit'),
            'updated_at' => now(),
        ]);

        if (! $updated) {
            $this->error('Setor não encontrado no Cloud.');

            return self::FAILURE;
        }

        $this->info('Setor vinculado ao Law.');

        return self::SUCCESS;
    }
}
