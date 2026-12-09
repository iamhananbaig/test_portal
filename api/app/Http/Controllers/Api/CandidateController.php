<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Candidate;
use App\Models\CandidateAnswer;
use App\Models\Test;
use App\Models\TestEvent;
use App\Models\TestQuestion;
use App\Services\ImageService;
use App\Services\TestSubmissionService;
use App\Support\Dates;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

class CandidateController extends Controller
{
    public function __construct(
        private ImageService $imageService,
        private TestSubmissionService $submissionService,
    ) {}

    public function validateTest(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'test_id' => ['required', 'string'],
        ]);

        $test = Test::where('test_id', $validated['test_id'])->first();

        if (! $test) {
            return response()->json(['message' => 'Test not found.', 'status' => 'not_found'], 404);
        }

        if ($test->status === 'expired') {
            return response()->json(['message' => 'This test has expired.', 'status' => 'expired'], 410);
        }

        if ($test->status === 'ready' && now()->greaterThan($test->expires_at)) {
            $test->update(['status' => 'expired']);

            return response()->json(['message' => 'This test has expired.', 'status' => 'expired'], 410);
        }

        if (in_array($test->status, ['pending_review', 'completed'])) {
            return response()->json(['message' => 'This test has already been completed.', 'status' => 'completed'], 409);
        }

        if ($test->notOpenYet()) {
            return $this->notOpenYetResponse($test);
        }

        return response()->json([
            'status' => $test->status,
            'candidate_name' => $test->candidate_name,
            'test_id' => $test->test_id,
        ]);
    }

    /**
     * Employees sign in with their employee ID and CNIC instead of a Test ID and see their own tests:
     * the ones they can take now or later, and their history with results once marking is final.
     * An unknown ID and a CNIC that doesn't match get the same reply, so neither can be probed.
     */
    public function employeeTests(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'employee_id' => ['required', 'string', 'max:50'],
            'cnic' => ['required', 'string', 'regex:/^\d{5}-\d{7}-\d$/'],
        ], ['cnic.regex' => 'CNIC must look like 35202-1234567-1.']);

        $person = Candidate::where('employee_id', trim($validated['employee_id']))
            ->where('cnic', $validated['cnic'])
            ->where('employment_status', '!=', Candidate::STATUS_LEFT)
            ->first();

        if (! $person) {
            return response()->json(['message' => 'No employee found with this employee ID and CNIC. Check both, or ask HR.'], 404);
        }

        $tests = $person->tests()->with('result')->withCount('test_questions')->get();

        $current = $tests
            ->filter(fn (Test $t) => $t->status === 'in_progress' || ($t->status === 'ready' && $t->expires_at?->isFuture()))
            ->sortBy(fn (Test $t) => ($t->available_from ?? $t->created_at)->getTimestamp());

        $history = $tests
            ->filter(fn (Test $t) => in_array($t->status, ['submitted', 'auto_submitted', 'pending_review', 'completed', 'expired'], true)
                || ($t->status === 'ready' && ! $t->expires_at?->isFuture()))
            ->sortByDesc(fn (Test $t) => ($t->submitted_at ?? $t->expires_at ?? $t->created_at)->getTimestamp())
            ->take(100);

        return response()->json([
            'name' => $person->name,
            'employee_id' => $person->employee_id,
            'tests' => $current->map(fn (Test $test) => [
                'test_id' => $test->test_id,
                'title' => $test->title,
                'status' => $test->status,
                'duration_minutes' => $test->duration_minutes,
                'question_count' => $test->test_questions_count,
                'available_from' => $test->available_from?->toISOString(),
                'start_by' => $test->status === 'ready' ? $test->expires_at?->toISOString() : null,
                'is_open' => ! $test->notOpenYet(),
            ])->values(),
            'history' => $history->map(fn (Test $test) => $this->historyRow($test))->values(),
        ]);
    }

    /**
     * One past test for the employee's history. Marks are shown only once the result is final;
     * a test that expired unstarted counts as missed.
     *
     * @return array<string, mixed>
     */
    private function historyRow(Test $test): array
    {
        $missed = $test->status === 'expired' || $test->status === 'ready';
        $final = $test->status === 'completed' && $test->result?->is_finalized;
        $total = (float) $test->total_marks;
        $obtained = $final ? (float) $test->result->total_obtained : null;

        return [
            'test_id' => $test->test_id,
            'title' => $test->title,
            'outcome' => $missed ? 'missed' : ($final ? 'graded' : 'marking'),
            'date' => ($missed ? $test->expires_at : ($test->submitted_at ?? $test->started_at))?->toISOString(),
            'question_count' => $test->test_questions_count,
            'total_marks' => $total,
            'obtained' => $obtained,
            'percent' => $final && $total > 0 ? round($obtained / $total * 100, 1) : null,
            'passed' => $final ? $test->passed() : null,
        ];
    }

    public function instructions(Test $test): JsonResponse
    {
        $test->load('test_questions.category');

        $categoryBreakdown = $test->test_questions
            ->groupBy(fn ($tq) => $tq->category->name ?? 'Unknown')
            ->map(fn ($items, $name) => [
                'category' => $name,
                'count' => $items->count(),
                'marks' => $items->sum(fn ($tq) => $tq->question_marks ?? 0),
            ])
            ->values();

        return response()->json([
            'test_id' => $test->test_id,
            'title' => $test->title,
            'candidate_name' => $test->candidate_name,
            'duration_minutes' => $test->duration_minutes,
            'total_marks' => $test->total_marks,
            'status' => $test->status,
            'available_from' => $test->available_from?->toISOString(),
            'start_by' => $test->status === 'ready' ? $test->expires_at?->toISOString() : null,
            'require_fullscreen' => (bool) $test->require_fullscreen,
            'category_breakdown' => $categoryBreakdown,
        ]);
    }

    public function start(Test $test): JsonResponse
    {
        if ($test->status === 'in_progress') {
            return $this->testResponse($test);
        }

        if ($test->status === 'ready' && now()->greaterThan($test->expires_at)) {
            $test->update(['status' => 'expired']);

            return response()->json(['message' => 'This test has expired.', 'status' => 'expired'], 410);
        }

        if (! in_array($test->status, ['ready'])) {
            return response()->json(['message' => 'Test cannot be started.'], 422);
        }

        if ($test->notOpenYet()) {
            return $this->notOpenYetResponse($test);
        }

        $now = now();
        $test->update([
            'status' => 'in_progress',
            'started_at' => $now,
            'expires_at' => $now->copy()->addMinutes($test->duration_minutes),
        ]);

        return $this->testResponse($test);
    }

    public function questions(Test $test): JsonResponse
    {
        if ($test->status !== 'in_progress') {
            return response()->json(['message' => 'Test is not in progress.'], 422);
        }

        if ($this->submissionService->isPastGrace($test)) {
            $this->autoSubmit($test);

            return response()->json(['message' => 'Time has expired. Test auto-submitted.', 'auto_submitted' => true], 408);
        }

        $testQuestions = TestQuestion::where('test_id', $test->id)
            ->with('category')
            ->get();

        $answers = CandidateAnswer::where('test_id', $test->id)
            ->get()
            ->keyBy('question_id');

        $questions = $testQuestions->map(function ($tq) use ($answers) {
            $answer = $answers->get($tq->question_id);
            $options = collect($tq->options_snapshot ?? []);

            return [
                'id' => $tq->question_id,
                'text' => $tq->question_text,
                'image_path' => $tq->question_image_path,
                'type' => $tq->question_type,
                'marks' => $tq->question_marks,
                'category' => $tq->category->name ?? 'Unknown',
                'category_id' => $tq->category_id,
                'display_order' => $tq->display_order,
                'options' => $options->map(fn ($opt) => [
                    'id' => $opt['id'],
                    'label' => $opt['label'],
                    'text' => $opt['text'],
                    'image_path' => $opt['image_path'] ?? null,
                ]),
                'selected_option_id' => $answer?->selected_option_id,
                'descriptive_answer' => $answer?->descriptive_answer,
                'answer_image_path' => $answer?->answer_image_path,
                'is_flagged' => $answer?->is_flagged ?? false,
            ];
        });

        $remainingSeconds = max(0, $test->expires_at->diffInSeconds(now(), false) * -1);

        return response()->json([
            'questions' => $questions->values(),
            'remaining_seconds' => (int) $remainingSeconds,
            'candidate_name' => $test->candidate_name,
            'test_id' => $test->test_id,
            'require_fullscreen' => (bool) $test->require_fullscreen,
        ]);
    }

    public function answer(Request $request, Test $test): JsonResponse
    {
        if ($test->status !== 'in_progress') {
            return response()->json(['message' => 'Test is not in progress.'], 422);
        }

        if ($this->submissionService->isPastGrace($test)) {
            $this->autoSubmit($test);

            return response()->json(['message' => 'Time has expired. Test auto-submitted.', 'auto_submitted' => true], 408);
        }

        $validated = $request->validate([
            'question_id' => ['required', 'integer'],
            'selected_option_id' => ['nullable', 'integer'],
            'descriptive_answer' => ['nullable', 'string'],
            'answer_image' => ['nullable', 'image', 'mimes:jpg,jpeg,png', 'max:5120'],
            'remove_answer_image' => ['sometimes', 'boolean'],
            'time_spent_seconds' => ['nullable', 'integer', 'min:0'],
        ]);

        $testQuestion = TestQuestion::where('test_id', $test->id)
            ->where('question_id', $validated['question_id'])
            ->first();

        if (! $testQuestion) {
            return response()->json(['message' => 'Question does not belong to this test.'], 422);
        }

        // Validate against the snapshot taken at generation time, not the live options table,
        // so later edits to the question bank cannot break an issued test.
        if (! empty($validated['selected_option_id'])) {
            $optionInSnapshot = collect($testQuestion->options_snapshot ?? [])
                ->contains(fn ($opt) => (int) $opt['id'] === (int) $validated['selected_option_id']);

            if (! $optionInSnapshot) {
                return response()->json(['message' => 'Option does not belong to this question.'], 422);
            }
        }

        $existing = CandidateAnswer::where('test_id', $test->id)
            ->where('question_id', $validated['question_id'])
            ->first();

        $updateData = [
            'selected_option_id' => $validated['selected_option_id'] ?? null,
            'descriptive_answer' => $validated['descriptive_answer'] ?? null,
        ];

        if (isset($validated['time_spent_seconds'])) {
            $updateData['time_spent_seconds'] = $validated['time_spent_seconds'];
        }

        $previousImage = $existing?->answer_image_path;

        if ($request->hasFile('answer_image')) {
            $updateData['answer_image_path'] = $this->imageService->save($request->file('answer_image'), 'answers');
        } elseif ($request->boolean('remove_answer_image')) {
            $updateData['answer_image_path'] = null;
        }

        CandidateAnswer::updateOrCreate(
            ['test_id' => $test->id, 'question_id' => $validated['question_id']],
            $updateData
        );

        if (array_key_exists('answer_image_path', $updateData) && $previousImage && $previousImage !== $updateData['answer_image_path']) {
            $this->imageService->delete($previousImage);
        }

        return response()->json([
            'message' => 'Answer saved.',
            'saved' => true,
            'answer_image_path' => array_key_exists('answer_image_path', $updateData)
                ? $updateData['answer_image_path']
                : $previousImage,
        ]);
    }

    public function flag(Request $request, Test $test): JsonResponse
    {
        if ($test->status !== 'in_progress') {
            return response()->json(['message' => 'Test is not in progress.'], 422);
        }

        if ($this->submissionService->isPastGrace($test)) {
            $this->autoSubmit($test);

            return response()->json(['message' => 'Time has expired. Test auto-submitted.', 'auto_submitted' => true], 408);
        }

        $validated = $request->validate([
            'question_id' => ['required', 'integer'],
        ]);

        $questionBelongsToTest = TestQuestion::where('test_id', $test->id)
            ->where('question_id', $validated['question_id'])
            ->exists();

        if (! $questionBelongsToTest) {
            return response()->json(['message' => 'Question does not belong to this test.'], 422);
        }

        $answer = CandidateAnswer::where('test_id', $test->id)
            ->where('question_id', $validated['question_id'])
            ->first();

        if ($answer) {
            $flagged = ! $answer->is_flagged;
            $answer->update(['is_flagged' => $flagged]);
        } else {
            $answer = CandidateAnswer::create([
                'test_id' => $test->id,
                'question_id' => $validated['question_id'],
                'is_flagged' => true,
            ]);
            $flagged = true;
        }

        return response()->json(['is_flagged' => $flagged]);
    }

    /**
     * Integrity events from the candidate's browser (tab switches, copy/paste, page reloads), sent in
     * small batches. Accepted while the test is running and during the post-deadline grace period.
     */
    public function events(Request $request, Test $test): JsonResponse
    {
        if ($test->status !== 'in_progress' || $this->submissionService->isPastGrace($test)) {
            return response()->json(['recorded' => 0]);
        }

        $validated = $request->validate([
            'events' => ['required', 'array', 'min:1', 'max:50'],
            'events.*.type' => ['required', Rule::in(TestEvent::TYPES)],
            'events.*.occurred_at' => ['required', 'date'],
            'events.*.duration_seconds' => ['nullable', 'integer', 'min:0', 'max:86400'],
            'events.*.question_number' => ['nullable', 'integer', 'min:1', 'max:1000'],
        ]);

        $start = $test->started_at;
        $now = now();
        $rows = collect($validated['events'])->map(fn ($e) => [
            'test_id' => $test->id,
            'type' => $e['type'],
            'question_number' => $e['question_number'] ?? null,
            'duration_seconds' => $e['duration_seconds'] ?? null,
            // Never trust the client clock beyond the test window.
            'occurred_at' => $this->withinWindow(Dates::fromClient($e['occurred_at']), $start ?? $now, $now),
            'created_at' => $now,
        ]);

        TestEvent::insert($rows->all());

        return response()->json(['recorded' => $rows->count()]);
    }

    private function withinWindow(Carbon $at, Carbon $from, Carbon $to): Carbon
    {
        return $at->lessThan($from) ? $from->copy() : ($at->greaterThan($to) ? $to->copy() : $at);
    }

    public function submit(Test $test): JsonResponse
    {
        if (! in_array($test->status, ['in_progress'])) {
            return response()->json(['message' => 'Test is not in progress.'], 422);
        }

        $method = $this->submissionService->isPastDeadline($test) ? 'auto' : 'manual';
        $test = $this->submissionService->submit($test, $method);

        return response()->json([
            'message' => 'Test submitted successfully.',
            'submitted' => true,
            'status' => $test->status,
        ]);
    }

    public function status(Test $test): JsonResponse
    {
        if ($test->status === 'in_progress' && $this->submissionService->isPastGrace($test)) {
            $test = $this->autoSubmit($test);

            return response()->json([
                'status' => $test->status,
                'auto_submitted' => true,
            ]);
        }

        return response()->json([
            'status' => $test->status,
            'submitted_at' => $test->submitted_at?->toISOString(),
            'ends_at' => $test->ends_at?->toISOString(),
        ]);
    }

    public function timeRemaining(Test $test): JsonResponse
    {
        if ($test->status !== 'in_progress') {
            return response()->json(['remaining_seconds' => 0, 'status' => $test->status]);
        }

        $remainingSeconds = max(0, $test->expires_at->diffInSeconds(now(), false) * -1);

        return response()->json([
            'remaining_seconds' => (int) $remainingSeconds,
            'status' => $test->status,
        ]);
    }

    private function testResponse(Test $test): JsonResponse
    {
        $remainingSeconds = max(0, $test->expires_at->diffInSeconds(now(), false) * -1);

        return response()->json([
            'message' => 'Test started.',
            'test_id' => $test->test_id,
            'status' => $test->status,
            'duration_minutes' => $test->duration_minutes,
            'remaining_seconds' => (int) $remainingSeconds,
            'candidate_name' => $test->candidate_name,
        ]);
    }

    private function notOpenYetResponse(Test $test): JsonResponse
    {
        return response()->json([
            // The portal shows available_from in the person's own time zone.
            'message' => "This test isn't open yet.",
            'status' => 'not_open',
            'available_from' => $test->available_from->toISOString(),
        ], 423);
    }

    private function autoSubmit(Test $test): Test
    {
        return $this->submissionService->submit($test, 'auto');
    }
}
