<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\InsufficientQuestionsException;
use App\Http\Controllers\Controller;
use App\Mail\TestInvitation;
use App\Models\Candidate;
use App\Models\Test;
use App\Models\TestProfile;
use App\Services\TestGenerationService;
use App\Support\Audit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\ResourceCollection;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;

class TestController extends Controller
{
    public function __construct(
        private TestGenerationService $testService,
    ) {}

    public function generate(Request $request): JsonResponse
    {
        $common = [
            'candidate_name' => ['required', 'string', 'max:255'],
            'candidate_cnic' => ['nullable', 'string', 'max:15'],
            'candidate_id' => ['nullable', 'exists:candidates,id'],
            'start_by' => ['nullable', 'date', 'after:now'],
            'force' => ['sometimes', 'boolean'],
        ];

        $usesProfile = $request->filled('test_profile_id');
        $validated = $request->validate($usesProfile
            ? $common + ['test_profile_id' => ['required', 'exists:test_profiles,id']]
            : $common + [
                'categories' => ['required', 'array', 'min:1'],
                'categories.*.category_id' => ['required', 'exists:categories,id'],
                'categories.*.count' => ['required', 'integer', 'min:1'],
                'duration_minutes' => ['required', 'integer', 'min:1'],
                'pass_percent' => ['nullable', 'numeric', 'min:0', 'max:100'],
                'shuffle_options' => ['sometimes', 'boolean'],
                'require_fullscreen' => ['sometimes', 'boolean'],
            ]);

        // One open test per person at a time, unless the admin confirms a second one.
        if (! empty($validated['candidate_id']) && ! $request->boolean('force') && ($active = $this->activeTestFor((int) $validated['candidate_id']))) {
            return response()->json([
                'message' => "{$validated['candidate_name']} already has a test that isn't finished ({$active->test_id}, ".str_replace('_', ' ', $active->status).').',
                'active_test' => ['id' => $active->id, 'test_id' => $active->test_id, 'status' => $active->status],
            ], 409);
        }

        $startBy = isset($validated['start_by']) ? Carbon::parse($validated['start_by']) : null;

        try {
            $test = $usesProfile
                ? $this->testService->generateFromProfile(
                    TestProfile::with('categories')->findOrFail($validated['test_profile_id']),
                    $validated['candidate_name'],
                    $validated['candidate_cnic'] ?? null,
                    $validated['candidate_id'] ?? null,
                    $startBy,
                )
                : $this->testService->generate(
                    $validated['candidate_name'],
                    $validated['candidate_cnic'] ?? null,
                    $validated['categories'],
                    $validated['duration_minutes'],
                    null,
                    $validated['candidate_id'] ?? null,
                    [
                        'start_by' => $startBy,
                        'pass_percent' => $validated['pass_percent'] ?? null,
                        'shuffle_options' => $request->boolean('shuffle_options', true),
                        'require_fullscreen' => $request->boolean('require_fullscreen'),
                    ],
                );
        } catch (InsufficientQuestionsException|\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 500);
        }

        return response()->json(['message' => 'Test generated successfully', 'data' => new TestResource($test)], 201);
    }

    /**
     * One test per selected person from a profile (e.g. an appraisal round for a department).
     * Each person is generated independently: a failure for one doesn't stop the rest. People who
     * already have an unfinished test are skipped unless `force` is set.
     */
    public function generateBulk(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'test_profile_id' => ['required', 'exists:test_profiles,id'],
            'candidate_ids' => ['required', 'array', 'min:1', 'max:200'],
            'candidate_ids.*' => ['integer', 'distinct', 'exists:candidates,id'],
            'start_by' => ['nullable', 'date', 'after:now'],
            'force' => ['sometimes', 'boolean'],
        ]);

        $profile = TestProfile::with('categories')->findOrFail($validated['test_profile_id']);
        $people = Candidate::whereIn('id', $validated['candidate_ids'])->orderBy('name')->get();
        $startBy = isset($validated['start_by']) ? Carbon::parse($validated['start_by']) : null;
        $force = $request->boolean('force');

        $results = $people->map(function (Candidate $person) use ($profile, $startBy, $force) {
            $row = ['candidate_id' => $person->id, 'name' => $person->name, 'employee_id' => $person->employee_id, 'email' => $person->email, 'phone' => $person->phone, 'test' => null, 'error' => null];

            if (! $force && ($active = $this->activeTestFor($person->id))) {
                return array_merge($row, ['skipped' => true, 'error' => "Already has an unfinished test ({$active->test_id})."]);
            }

            try {
                $test = $this->testService->generateFromProfile($profile, $person->name, $person->cnic, $person->id, $startBy);
                $row['test'] = ['id' => $test->id, 'test_id' => $test->test_id, 'expires_at' => $test->expires_at];
            } catch (InsufficientQuestionsException|\InvalidArgumentException $e) {
                $row['error'] = $e->getMessage();
            }

            return $row;
        });

        return response()->json([
            'created' => $results->whereNotNull('test')->count(),
            'failed' => $results->whereNotNull('error')->count(),
            'results' => $results->values(),
        ], 201);
    }

    /**
     * Move the start-by deadline of a test that hasn't been started — including one that expired
     * unstarted, which becomes startable again.
     */
    public function extend(Request $request, Test $test): JsonResponse
    {
        $validated = $request->validate(['start_by' => ['required', 'date', 'after:now']]);

        if (! in_array($test->status, ['ready', 'expired'], true)) {
            return response()->json(['message' => 'Only tests that have not been started can be extended.'], 422);
        }

        $test->update(['status' => 'ready', 'expires_at' => Carbon::parse($validated['start_by']), 'reminded_at' => null]);

        return response()->json(['message' => 'Start window extended.', 'data' => new TestResource($test->fresh())]);
    }

    /** Email the candidate their Test ID and link (queued). */
    public function sendEmail(Request $request, Test $test): JsonResponse
    {
        $validated = $request->validate(['email' => ['nullable', 'email', 'max:255']]);
        $email = $validated['email'] ?? $test->candidate?->email;

        if (! $email) {
            return response()->json(['message' => 'No email address — add one to the person, or enter it here.'], 422);
        }
        if ($test->status !== 'ready') {
            return response()->json(['message' => 'Only tests that are ready to start can be sent.'], 422);
        }

        Mail::to($email)->queue(new TestInvitation($test));
        $test->update(['invited_at' => now()]);
        Audit::log('emailed', "Sent Test ID to {$email}", $test);

        return response()->json(['message' => "Sent to {$email}.", 'data' => new TestResource($test->fresh())]);
    }

    private function activeTestFor(int $candidateId): ?Test
    {
        return Test::where('candidate_id', $candidateId)
            ->whereIn('status', ['ready', 'in_progress'])
            ->where(fn ($q) => $q->where('status', 'in_progress')->orWhere('expires_at', '>', now()))
            ->latest()
            ->first();
    }

    public function index(Request $request): ResourceCollection
    {
        $query = Test::query()->with('candidate')->withCount('leftTestEvents');

        if ($request->filled('status')) {
            $query->where('status', $request->input('status'));
        }

        if ($request->filled('search')) {
            $search = str_replace(['%', '_'], ['\\%', '\\_'], $request->input('search'));
            $query->where(function ($q) use ($search) {
                $q->where('candidate_name', 'like', "%{$search}%")
                    ->orWhere('candidate_cnic', 'like', "%{$search}%")
                    ->orWhere('test_id', 'like', "%{$search}%");
            });
        }

        $tests = $query->latest()->paginate(min((int) $request->input('per_page', 15), 100));

        return TestResource::collection($tests);
    }

    public function show(Test $test): TestResource
    {
        return new TestResource($test->load(['test_questions.question', 'test_questions.category', 'candidate']));
    }

    public function start(Test $test): JsonResponse
    {
        if ($test->status !== 'ready') {
            return response()->json(['message' => 'Test cannot be started.'], 422);
        }

        $now = now();
        $test->update([
            'status' => 'in_progress',
            'started_at' => $now,
            'expires_at' => $now->copy()->addMinutes($test->duration_minutes),
        ]);

        return response()->json([
            'message' => 'Test started.',
            'data' => new TestResource($test->fresh(['test_questions.question', 'test_questions.category'])),
        ]);
    }
}
