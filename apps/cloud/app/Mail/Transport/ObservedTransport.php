<?php

namespace App\Mail\Transport;

use Closure;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\TransportInterface;
use Symfony\Component\Mime\RawMessage;

final class ObservedTransport implements TransportInterface
{
    /** @param  Closure(bool): void  $observer */
    public function __construct(private readonly TransportInterface $transport, private readonly Closure $observer) {}

    public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
    {
        try {
            $sent = $this->transport->send($message, $envelope);
        } catch (TransportExceptionInterface $exception) {
            ($this->observer)(false);

            throw $exception;
        }
        ($this->observer)(true);

        return $sent;
    }

    public function __toString(): string
    {
        return (string) $this->transport;
    }
}
