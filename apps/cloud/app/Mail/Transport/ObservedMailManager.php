<?php

namespace App\Mail\Transport;

use Closure;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Mail\MailManager;
use Symfony\Component\Mailer\Transport\TransportInterface;

/** Gerenciador de e-mail do Laravel que avisa, a cada envio, se a mensagem saiu. Não vê destinatário nem conteúdo. */
final class ObservedMailManager extends MailManager
{
    /** @param  Closure(bool): void  $observer */
    public function __construct(Application $app, private readonly Closure $observer)
    {
        parent::__construct($app);
    }

    public function createSymfonyTransport(array $config): TransportInterface
    {
        return new ObservedTransport(parent::createSymfonyTransport($config), $this->observer);
    }
}
