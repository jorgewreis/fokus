<?php

namespace App\Console\Commands;

use App\Services\LawNotices;
use Illuminate\Console\Command;

class SendLawNotices extends Command
{
    protected $signature = 'law:send-notices';

    protected $description = 'Refaz o envio dos avisos que o Fokus Law ainda não confirmou.';

    public function handle(LawNotices $notices): int
    {
        return $notices->sendPending() ? self::SUCCESS : self::FAILURE;
    }
}
