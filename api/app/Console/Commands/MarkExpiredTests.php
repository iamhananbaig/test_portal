<?php

namespace App\Console\Commands;

use App\Models\Test;
use App\Services\TestSubmissionService;
use Illuminate\Console\Command;

class MarkExpiredTests extends Command
{
    protected $signature = 'app:mark-expired-tests';

    protected $description = 'Expire unstarted tests past their start window and auto-submit abandoned in-progress tests';

    public function handle(TestSubmissionService $submissionService): int
    {
        $expiredCount = Test::query()
            ->where('status', 'ready')
            ->where('expires_at', '<', now())
            ->update(['status' => 'expired']);

        if ($expiredCount > 0) {
            $this->info("Marked {$expiredCount} test(s) as expired.");
        }

        $submittedCount = 0;
        Test::query()
            ->where('status', 'in_progress')
            ->where('expires_at', '<', now()->subSeconds(TestSubmissionService::GRACE_SECONDS))
            ->each(function (Test $test) use ($submissionService, &$submittedCount) {
                $submissionService->submit($test, 'auto');
                $submittedCount++;
            });

        if ($submittedCount > 0) {
            $this->info("Auto-submitted {$submittedCount} abandoned test(s).");
        }

        return Command::SUCCESS;
    }
}
