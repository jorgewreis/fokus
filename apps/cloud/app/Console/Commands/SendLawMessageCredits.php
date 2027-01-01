<?php

namespace App\Console\Commands;

use App\Services\LawMessageCredits;
use Illuminate\Console\Command;

class SendLawMessageCredits extends Command
{
    protected $signature = 'law:send-message-credits';

    protected $description = 'Refaz o envio dos créditos do WhatsApp que o Fokus Law ainda não confirmou.';

    public function handle(LawMessageCredits $credits): int
    {
        return $credits->sendPending() ? self::SUCCESS : self::FAILURE;
    }
}
