<?php

namespace App\Mail;

use App\Models\LawBetaApplication;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

final class LawBetaApplicationNotification extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public LawBetaApplication $application)
    {
    }

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Nova candidatura ao beta do Fokus Law · '.$this->application->profile);
    }

    public function content(): Content
    {
        return new Content(view: 'emails.law-beta-application-notification', with: [
            'application' => $this->application,
        ]);
    }
}
