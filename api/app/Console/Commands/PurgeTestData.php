<?php

namespace App\Console\Commands;

use App\Models\AuditLog;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Start fresh: delete every test and everything hanging off it (questions issued, answers and their
 * images, results, integrity events), all people (candidates and employees, with their employee-ID
 * history and CVs), test profiles, department / designation lists and queued emails. Keeps the
 * question bank, users and the audit log. Back up the database first.
 */
#[Signature('app:purge-data {--force : Skip the confirmation prompt}')]
#[Description('Delete all tests, results, people, test profiles and lists (keeps question bank, users, audit log)')]
class PurgeTestData extends Command
{
    /** Child tables first, so foreign keys are never violated. */
    private const TABLES = [
        'test_events', 'candidate_answers', 'results', 'test_questions', 'tests',
        'employee_id_changes', 'candidates',
        'test_profile_categories', 'test_profiles',
        'lookups', 'jobs', 'failed_jobs',
    ];

    public function handle(): int
    {
        $counts = collect(self::TABLES)->mapWithKeys(fn ($t) => [$t => DB::table($t)->count()]);
        $answerImages = count(Storage::disk('public')->allFiles('answers'));
        $cvFiles = count(Storage::disk('uploads')->allFiles('cvs'));

        $this->table(['Will delete', 'Rows'], [
            ...$counts->map(fn ($n, $t) => [$t, $n])->values(),
            ['answer image files', $answerImages],
            ['CV files', $cvFiles],
        ]);
        $this->line('Kept: question bank (categories, questions, options, images), users, audit log.');

        if (! $this->option('force')) {
            $this->warn('This cannot be undone. Back up the database first.');
            if ($this->ask('Type DELETE to continue') !== 'DELETE') {
                $this->info('Nothing deleted.');

                return self::FAILURE;
            }
        }

        DB::transaction(function () {
            foreach (self::TABLES as $table) {
                DB::table($table)->delete();
            }
        });

        Storage::disk('public')->deleteDirectory('answers');
        Storage::disk('uploads')->deleteDirectory('cvs');

        // Run from the server console, so there's no signed-in admin to credit (Audit::log needs one).
        AuditLog::create([
            'user_name' => 'Server console',
            'action' => 'purged',
            'subject_type' => 'System',
            'summary' => "Deleted all data except the question bank and users with app:purge-data ({$counts['tests']} tests, {$counts['candidates']} people, {$counts['test_profiles']} test profiles)",
        ]);

        $this->info("Deleted {$counts['tests']} tests, {$counts['candidates']} people and {$counts['test_profiles']} test profiles.");

        return self::SUCCESS;
    }
}
