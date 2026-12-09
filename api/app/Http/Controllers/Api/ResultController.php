<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CandidateAnswer;
use App\Models\Test;
use App\Models\TestEvent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\ResourceCollection;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class ResultController extends Controller
{
    public function index(Request $request): ResourceCollection
    {
        $query = Test::query()
            ->with('result')
            ->withCount('leftTestEvents')
            ->whereIn('status', ['completed', 'pending_review']);

        if ($search = $request->input('search')) {
            $search = str_replace(['%', '_'], ['\\%', '\\_'], $search);
            $query->where(function ($q) use ($search) {
                $q->where('candidate_name', 'like', "%{$search}%")
                    ->orWhere('candidate_cnic', 'like', "%{$search}%")
                    ->orWhere('test_id', 'like', "%{$search}%");
            });
        }

        if ($status = $request->input('status')) {
            $query->where('status', $status);
        }

        $results = $query->latest()
            ->paginate(min((int) $request->input('per_page', 15), 100));

        return ResultResource::collection($results);
    }

    public function show(Test $test): JsonResponse
    {
        $test->load([
            'result',
            'test_questions' => fn ($q) => $q->with('category')->orderBy('display_order'),
            'candidateAnswers',
        ]);

        $answersByQuestion = $test->candidateAnswers->keyBy('question_id');

        $questions = $test->test_questions->map(function ($tq) use ($answersByQuestion) {
            $answer = $answersByQuestion->get($tq->question_id);
            $options = collect($tq->options_snapshot ?? []);

            return [
                'question_id' => $tq->question_id,
                'text' => $tq->question_text,
                'image_path' => $tq->question_image_path,
                'type' => $tq->question_type,
                'marks' => (float) $tq->question_marks,
                'category' => $tq->category?->name ?? 'Unknown',
                'display_order' => $tq->display_order,
                'options' => $options->map(fn ($opt) => [
                    'id' => $opt['id'],
                    'label' => $opt['label'],
                    'text' => $opt['text'],
                    'image_path' => $opt['image_path'] ?? null,
                    'is_correct' => $opt['is_correct'] ?? false,
                ]),
                'selected_option_id' => $answer?->selected_option_id,
                'descriptive_answer' => $answer?->descriptive_answer,
                'answer_image_path' => $answer?->answer_image_path,
                'awarded_marks' => $answer?->awarded_marks !== null ? (float) $answer->awarded_marks : null,
                'is_flagged' => (bool) ($answer?->is_flagged ?? false),
                'answered_at' => $answer?->updated_at,
            ];
        });

        $categoryBreakdown = $test->test_questions
            ->groupBy(fn ($tq) => $tq->category?->name ?? 'Unknown')
            ->map(function ($questions, $categoryName) use ($answersByQuestion) {
                $totalMarks = $questions->sum(fn ($tq) => (float) $tq->question_marks);
                $obtainedMarks = 0;

                foreach ($questions as $tq) {
                    $answer = $answersByQuestion->get($tq->question_id);
                    if ($answer?->awarded_marks !== null) {
                        $obtainedMarks += (float) $answer->awarded_marks;
                    }
                }

                return [
                    'category' => $categoryName,
                    'total_marks' => $totalMarks,
                    'obtained_marks' => $obtainedMarks,
                ];
            })
            ->values();

        $result = $test->result;

        return response()->json([
            'test' => [
                'id' => $test->id,
                'test_id' => $test->test_id,
                'candidate_name' => $test->candidate_name,
                'candidate_cnic' => $test->candidate_cnic,
                'duration_minutes' => $test->duration_minutes,
                'total_marks' => (float) $test->total_marks,
                'status' => $test->status,
                'created_at' => $test->created_at,
                'started_at' => $test->started_at,
                'submitted_at' => $test->submitted_at,
                'submission_method' => $test->submission_method,
                'pass_percent' => $test->pass_percent,
                'passed' => $test->passed(),
                'require_fullscreen' => (bool) $test->require_fullscreen,
                'invited_at' => $test->invited_at,
                'candidate_id' => $test->candidate_id,
                'candidate_email' => $test->candidate?->email,
                'candidate_phone' => $test->candidate?->phone,
                'title' => $test->title,
                'available_from' => $test->available_from,
                'expires_at' => $test->expires_at,
                'remaining_seconds' => $test->status === 'in_progress' && $test->expires_at
                    ? max(0, (int) now()->diffInSeconds($test->expires_at, false))
                    : null,
            ],
            'progress' => $this->progress($test, $answersByQuestion),
            'integrity' => $this->integrity($test),
            'result' => $result ? [
                'mcq_marks' => (float) $result->mcq_marks,
                'descriptive_marks' => (float) $result->descriptive_marks,
                'total_obtained' => (float) $result->total_obtained,
                'is_finalized' => $result->is_finalized,
            ] : null,
            'category_breakdown' => $categoryBreakdown,
            'questions' => $questions,
        ]);
    }

    /**
     * How far the candidate has got: answered / flagged counts and when they last saved anything.
     *
     * @param  Collection<int, CandidateAnswer>  $answersByQuestion
     * @return array<string, mixed>
     */
    private function progress(Test $test, Collection $answersByQuestion): array
    {
        $answered = $answersByQuestion->filter(
            fn (CandidateAnswer $a) => $a->selected_option_id !== null
                || filled($a->descriptive_answer)
                || filled($a->answer_image_path)
        );

        // Provisional MCQ score from the answer key snapshot: what the candidate would get if they
        // submitted now. Final marks are only written on submission.
        $provisional = 0.0;
        $provisionalCorrect = 0;
        foreach ($test->test_questions as $tq) {
            $selected = $answersByQuestion->get($tq->question_id)?->selected_option_id;
            if ($tq->question_type !== 'mcq' || $selected === null) {
                continue;
            }
            $correct = collect($tq->options_snapshot ?? [])->first(fn ($o) => ! empty($o['is_correct']));
            if ($correct && (int) $correct['id'] === (int) $selected) {
                $provisional += (float) $tq->question_marks;
                $provisionalCorrect++;
            }
        }

        return [
            'total' => $test->test_questions->count(),
            'answered' => $answered->count(),
            'provisional_mcq_marks' => round($provisional, 2),
            'provisional_correct' => $provisionalCorrect,
            'mcq_total_marks' => (float) $test->test_questions->where('question_type', 'mcq')->sum('question_marks'),
            'flagged' => $answersByQuestion->where('is_flagged', true)->count(),
            'last_activity_at' => $answersByQuestion->max('updated_at'),
        ];
    }

    /**
     * Tab switches and similar events recorded while the candidate took the test.
     *
     * @return array<string, mixed>
     */
    private function integrity(Test $test): array
    {
        $events = $test->events()->get();
        $left = $events->whereIn('type', [TestEvent::TAB_HIDDEN, TestEvent::WINDOW_BLUR]);

        return [
            'tab_switches' => $events->where('type', TestEvent::TAB_HIDDEN)->count(),
            'window_switches' => $events->where('type', TestEvent::WINDOW_BLUR)->count(),
            'time_away_seconds' => (int) $left->sum('duration_seconds'),
            'longest_away_seconds' => (int) ($left->max('duration_seconds') ?? 0),
            'copies' => $events->where('type', TestEvent::COPY)->count(),
            'pastes' => $events->where('type', TestEvent::PASTE)->count(),
            'reloads' => $events->where('type', TestEvent::PAGE_RELOAD)->count(),
            'fullscreen_exits' => $events->where('type', TestEvent::FULLSCREEN_EXIT)->count(),
            'events' => $events->map(fn (TestEvent $e) => [
                'id' => $e->id,
                'type' => $e->type,
                'question_number' => $e->question_number,
                'duration_seconds' => $e->duration_seconds,
                'occurred_at' => $e->occurred_at,
            ])->values(),
        ];
    }

    public function dashboardStats(): JsonResponse
    {
        $stats = [
            'total_questions' => DB::table('questions')->count(),
            'active_questions' => DB::table('questions')->where('is_active', true)->count(),
            'total_categories' => DB::table('categories')->count(),
            'tests_by_status' => [
                'ready' => DB::table('tests')->where('status', 'ready')->count(),
                'in_progress' => DB::table('tests')->where('status', 'in_progress')->count(),
                'pending_review' => DB::table('tests')->where('status', 'pending_review')->count(),
                'completed' => DB::table('tests')->where('status', 'completed')->count(),
                'expired' => DB::table('tests')->where('status', 'expired')->count(),
            ],
            'total_tests' => DB::table('tests')->count(),
            'pending_marking' => DB::table('tests')->where('status', 'pending_review')->count(),
        ];

        return response()->json($stats);
    }
}
