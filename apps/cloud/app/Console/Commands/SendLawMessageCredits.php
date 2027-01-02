<?php

namespace App\Console\Commands;

use App\Services\LawCreditSales;
use App\Services\LawMessageCredits;
use Illuminate\Console\Command;

class SendLawMessageCredits extends Command
{
    protected $signature = 'law:send-message-credits';

    protected $description = 'Refaz o que ficou pela metade nos créditos do WhatsApp: envio ao Fokus Law, pagamentos, faturas e devoluções.';

    public function handle(LawMessageCredits $credits, LawCreditSales $sales): int
    {
        $sent = $credits->sendPending();

        return $sales->work() && $sent ? self::SUCCESS : self::FAILURE;
    }
}
