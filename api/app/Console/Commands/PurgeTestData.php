<?php

namespace App\Console\Commands;

use App\Models\AuditLog;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Start fresh: delete every test and everything hanging off it (questions issued, answers and their
 * images, results, integrity events), queued emails, and department / designation list entries no
 * one uses. Keeps the question bank, users, people (with employee-ID history and CVs), test
 * profiles and the audit log. Back up the database first.
 */
#[Signature('app:purge-data {--force : Skip the confirmation prompt}')]
#[Description('Delete all tests, answers, results and test logs (keeps question bank, users, people, profiles, audit log)')]
class PurgeTestData extends Command
{
    /** Child tables first, so foreign keys are never violated. */
    private const TABLES = ['test_events', 'candidate_answers', 'results', 'test_questions', 'tests', 'jobs', 'failed_jobs'];

    public function handle(): int
    {
        $counts = collect(self::TABLES)->mapWithKeys(fn ($t) => [$t => DB::table($t)->count()]);
        $unusedLookups = $this->unusedLookups();
        $answerImages = count(Storage::disk('public')->allFiles('answers'));

        $this->table(['Will delete', 'Rows'], [
            ...$counts->map(fn ($n, $t) => [$t, $n])->values(),
            ['lookups (unused departments / designations)', $unusedLookups->count()],
            ['answer image files', $answerImages],
        ]);
        $this->line('Kept: question bank, users, people + employee-ID history + CVs, test profiles, audit log, list entries in use.');

        if (! $this->option('force')) {
            $this->warn('This cannot be undone. Back up the database first.');
            if ($this->ask('Type DELETE to continue') !== 'DELETE') {
                $this->info('Nothing deleted.');

                return self::FAILURE;
            }
        }

        DB::transaction(function () use ($unusedLookups) {
            foreach (self::TABLES as $table) {
                DB::table($table)->delete();
            }
            DB::table('lookups')->whereIn('id', $unusedLookups)->delete();
        });

        Storage::disk('public')->deleteDirectory('answers');

        // Run from the server console, so there's no signed-in admin to credit (Audit::log needs one).
        AuditLog::create([
            'user_name' => 'Server console',
            'action' => 'purged',
            'subject_type' => 'System',
            'summary' => "Deleted all test data ({$counts['tests']} tests, {$counts['results']} results) with app:purge-data",
        ]);

        $this->info("Deleted {$counts['tests']} tests and their answers, results and logs.");

        return self::SUCCESS;
    }

    /** List entries (departments / designations) that no person uses. */
    private function unusedLookups(): Collection
    {
        return DB::table('lookups')
            ->where(fn ($q) => $q
                ->where(fn ($q) => $q->where('type', 'department')->whereNotIn('name', DB::table('candidates')->whereNotNull('department')->select('department')))
                ->orWhere(fn ($q) => $q->where('type', 'designation')->whereNotIn('name', DB::table('candidates')->whereNotNull('designation')->select('designation'))))
            ->pluck('id');
    }
}
