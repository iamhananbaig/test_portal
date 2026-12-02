<?php

namespace App\Mail;

use App\Models\Test;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class TestReminder extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    public function __construct(public Test $test) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Reminder: start your test by {$this->test->expires_at?->format('d-M-Y, g:i A')}");
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.test-reminder', with: [
            'test' => $this->test,
            'link' => rtrim((string) config('app.frontend_url'), '/').'/candidate?id='.$this->test->test_id,
        ]);
    }
}
