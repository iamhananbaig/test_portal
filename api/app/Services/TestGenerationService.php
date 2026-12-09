<?php

namespace App\Services;

use App\Exceptions\InsufficientQuestionsException;
use App\Models\Category;
use App\Models\Question;
use App\Models\Test;
use App\Models\TestProfile;
use App\Models\TestQuestion;
use App\Support\Dates;
use Illuminate\Support\Facades\DB;

class TestGenerationService
{
    public function generate(
        string $candidateName,
        ?string $candidateCnic,
        array $categoryConfig,
        int $durationMinutes,
        ?int $testProfileId = null,
        ?int $candidateId = null,
        array $settings = [],
    ): Test {
        $this->validateCategories($categoryConfig);
        $shuffle = $settings['shuffle_options'] ?? true;

        $totalMarks = 0;
        $testQuestions = [];
        $orderCounters = [];

        foreach ($categoryConfig as $config) {
            $categoryId = $config['category_id'];
            $count = $config['count'];

            $questions = Question::query()
                ->with('options')
                ->where('category_id', $categoryId)
                ->where('is_active', true)
                ->inRandomOrder()
                ->limit($count)
                ->get();

            if ($questions->count() < $count) {
                $category = Category::findOrFail($categoryId);
                throw new InsufficientQuestionsException(
                    "{$count} {$category->name} questions requested, but only {$questions->count()} active questions are available."
                );
            }

            $orderCounters[$categoryId] = 0;
            foreach ($questions as $question) {
                $orderCounters[$categoryId]++;
                $totalMarks += $question->marks;
                $testQuestions[] = [
                    'question_id' => $question->id,
                    'category_id' => $categoryId,
                    'display_order' => $orderCounters[$categoryId],
                    'question_text' => $question->text,
                    'question_type' => $question->type,
                    'question_marks' => $question->marks,
                    'question_image_path' => $question->image_path,
                    'options_snapshot' => $this->snapshotOptions($question->options, $shuffle),
                ];
            }
        }

        // Start window: opens at available_from (or straight away) and closes at "start by" — an
        // explicit time, else 24 hours after it opens.
        $availableFrom = isset($settings['available_from']) ? Dates::fromClient($settings['available_from']) : null;
        $startBy = isset($settings['start_by'])
            ? Dates::fromClient($settings['start_by'])
            : ($availableFrom ?? now())->copy()->addHours(24);

        if ($availableFrom && $startBy->lessThanOrEqualTo($availableFrom)) {
            throw new \InvalidArgumentException('The start-by time must be after the time the test opens.');
        }

        return DB::transaction(function () use ($candidateName, $candidateCnic, $candidateId, $durationMinutes, $totalMarks, $testQuestions, $startBy, $availableFrom, $settings) {
            $testId = $this->generateUniqueId();

            $test = Test::create([
                'test_id' => $testId,
                'title' => $settings['title'] ?? null,
                'candidate_name' => $candidateName,
                'candidate_cnic' => $candidateCnic,
                'candidate_id' => $candidateId,
                'duration_minutes' => $durationMinutes,
                'total_marks' => $totalMarks,
                'pass_percent' => $settings['pass_percent'] ?? null,
                'require_fullscreen' => (bool) ($settings['require_fullscreen'] ?? false),
                'status' => 'ready',
                'created_at' => now(),
                'available_from' => $availableFrom,
                'expires_at' => $startBy,
            ]);

            foreach ($testQuestions as $tq) {
                TestQuestion::create(array_merge($tq, ['test_id' => $test->id]));
            }

            return $test->load('test_questions.question');
        });
    }

    public function generateFromProfile(
        TestProfile $profile,
        string $candidateName,
        ?string $candidateCnic,
        ?int $candidateId = null,
        ?\DateTimeInterface $startBy = null,
        ?\DateTimeInterface $availableFrom = null,
    ): Test {
        $categoryConfig = $profile->categories->map(fn ($cat) => [
            'category_id' => $cat->category_id,
            'count' => $cat->question_count,
        ])->toArray();

        return $this->generate(
            $candidateName,
            $candidateCnic,
            $categoryConfig,
            $profile->duration_minutes,
            $profile->id,
            $candidateId,
            [
                'title' => $profile->name,
                'available_from' => $availableFrom,
                'start_by' => $startBy ?? Dates::fromClient($availableFrom ?? now())->addHours($profile->start_window_hours ?: 24),
                'pass_percent' => $profile->pass_percent,
                'shuffle_options' => $profile->shuffle_options,
                'require_fullscreen' => $profile->require_fullscreen,
            ],
        );
    }

    /**
     * Option snapshot for one question. With shuffling, the options are put in a random order and
     * relabelled A–D, so each candidate sees a different order; grading is by option ID, not label.
     *
     * @return list<array<string, mixed>>
     */
    private function snapshotOptions($options, bool $shuffle): array
    {
        $ordered = $shuffle ? $options->shuffle() : $options->sortBy('label');
        $labels = range('A', 'Z');

        return $ordered->values()->map(fn ($opt, $i) => [
            'id' => $opt->id,
            'label' => $shuffle ? $labels[$i] : $opt->label,
            'text' => $opt->text,
            'image_path' => $opt->image_path,
            'is_correct' => $opt->is_correct,
        ])->all();
    }

    private function validateCategories(array $categoryConfig): void
    {
        if (empty($categoryConfig)) {
            throw new \InvalidArgumentException('At least one category must be selected.');
        }

        foreach ($categoryConfig as $config) {
            if (empty($config['category_id']) || empty($config['count']) || $config['count'] < 1) {
                throw new \InvalidArgumentException('Each category must have a valid ID and question count.');
            }

            Category::where('id', $config['category_id'])->where('is_active', true)->firstOrFail();
        }
    }

    private function generateUniqueId(): string
    {
        $maxAttempts = 10;
        for ($attempt = 0; $attempt < $maxAttempts; $attempt++) {
            $id = $this->randomChunk(4).'-'.$this->randomChunk(4);
            if (! Test::where('test_id', $id)->exists()) {
                return $id;
            }
        }

        throw new \RuntimeException('Failed to generate a unique test ID after '.$maxAttempts.' attempts.');
    }

    /**
     * Candidates type the ID by hand, so exclude look-alike characters (0/O, 1/I/L).
     */
    private function randomChunk(int $length): string
    {
        $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
        $chunk = '';

        for ($i = 0; $i < $length; $i++) {
            $chunk .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        }

        return $chunk;
    }
}
