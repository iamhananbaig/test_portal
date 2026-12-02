<?php

namespace App\Mail;

use App\Models\Test;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class TestInvitation extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    public function __construct(public Test $test) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Your test ID: {$this->test->test_id}");
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.test-invitation', with: [
            'test' => $this->test,
            'link' => rtrim((string) config('app.frontend_url'), '/').'/candidate?id='.$this->test->test_id,
        ]);
    }
}
