<?php

namespace App\Services;

use App\Models\CandidateAnswer;
use App\Models\Result;
use App\Models\Test;
use App\Models\TestQuestion;
use Illuminate\Support\Facades\DB;

class TestSubmissionService
{
    /**
     * Seconds after expires_at during which in-flight answer saves are still accepted,
     * to absorb network latency and client clock drift at the very end of a test.
     */
    public const GRACE_SECONDS = 30;

    public function isPastDeadline(Test $test): bool
    {
        return $test->expires_at !== null && now()->greaterThan($test->expires_at);
    }

    public function isPastGrace(Test $test): bool
    {
        return $test->expires_at !== null
            && now()->greaterThan($test->expires_at->copy()->addSeconds(self::GRACE_SECONDS));
    }

    /**
     * Grade MCQ answers and move the test out of in_progress. Safe to call concurrently:
     * the row is locked and a test that is no longer in progress is left untouched.
     */
    public function submit(Test $test, string $method): Test
    {
        return DB::transaction(function () use ($test, $method) {
            $test = Test::lockForUpdate()->findOrFail($test->id);

            if ($test->status !== 'in_progress') {
                return $test;
            }

            $now = now();

            $testQuestions = TestQuestion::where('test_id', $test->id)
                ->get()
                ->keyBy('question_id');

            $correctOptionIds = [];
            foreach ($testQuestions as $tq) {
                foreach ($tq->options_snapshot ?? [] as $opt) {
                    if (! empty($opt['is_correct'])) {
                        $correctOptionIds[$tq->question_id] = (int) $opt['id'];
                    }
                }
            }

            $answers = CandidateAnswer::where('test_id', $test->id)
                ->whereNotNull('selected_option_id')
                ->get();

            $mcqMarks = 0;
            foreach ($answers as $answer) {
                $tq = $testQuestions->get($answer->question_id);
                if (! $tq || $tq->question_type !== 'mcq') {
                    continue;
                }

                $isCorrect = ($correctOptionIds[$answer->question_id] ?? null) === (int) $answer->selected_option_id;
                $marks = $isCorrect ? (float) ($tq->question_marks ?? 1) : 0;
                $answer->update(['awarded_marks' => $marks]);
                $mcqMarks += $marks;
            }

            $mcqMarks = round($mcqMarks, 2);
            $hasDescriptive = $testQuestions->contains(fn ($tq) => $tq->question_type === 'descriptive');

            $test->update([
                'status' => $hasDescriptive ? 'pending_review' : 'completed',
                'submitted_at' => $now,
                'ends_at' => $now,
                'submission_method' => $method,
            ]);

            $existingResult = Result::where('test_id', $test->id)->first();
            if ($existingResult) {
                $existingResult->update([
                    'mcq_marks' => $mcqMarks,
                    'total_obtained' => $mcqMarks + (float) $existingResult->descriptive_marks,
                ]);
            } else {
                Result::create([
                    'test_id' => $test->id,
                    'mcq_marks' => $mcqMarks,
                    'descriptive_marks' => 0,
                    'total_obtained' => $mcqMarks,
                    'is_finalized' => ! $hasDescriptive,
                ]);
            }

            return $test;
        });
    }
}
