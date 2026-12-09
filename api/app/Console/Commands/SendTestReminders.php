<?php

namespace App\Console\Commands;

use App\Mail\TestReminder;
use App\Models\Test;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Mail;

/**
 * Emails a reminder once, a few hours before a test's start window closes, to candidates who were
 * sent their Test ID but haven't started. Short windows (under 6 hours) don't get reminders.
 */
class SendTestReminders extends Command
{
    protected $signature = 'app:send-test-reminders {--hours=3 : Remind this many hours before the deadline}';

    protected $description = 'Remind candidates who have not started their test before the start window closes';

    public function handle(): int
    {
        $hours = (int) $this->option('hours');
        $sent = 0;

        Test::query()
            ->with('candidate')
            ->where('status', 'ready')
            ->whereNull('reminded_at')
            ->whereNotNull('invited_at')
            ->whereBetween('expires_at', [now(), now()->addHours($hours)])
            ->each(function (Test $test) use (&$sent) {
                // Short windows (e.g. an hour) need no reminder.
                if (! $test->candidate?->email || ($test->available_from ?? $test->created_at)->diffInHours($test->expires_at) < 6) {
                    return;
                }
                Mail::to($test->candidate->email)->queue(new TestReminder($test));
                $test->update(['reminded_at' => now()]);
                $sent++;
            });

        if ($sent) {
            $this->info("Sent {$sent} reminder(s).");
        }

        return self::SUCCESS;
    }
}
