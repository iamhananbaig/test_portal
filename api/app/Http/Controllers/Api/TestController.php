<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\InsufficientQuestionsException;
use App\Http\Controllers\Controller;
use App\Models\Candidate;
use App\Models\Test;
use App\Models\TestProfile;
use App\Services\TestGenerationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\ResourceCollection;

class TestController extends Controller
{
    public function __construct(
        private TestGenerationService $testService,
    ) {}

    public function generate(Request $request): JsonResponse
    {
        $testProfileId = $request->input('test_profile_id');
        $candidateId = $request->input('candidate_id');

        if ($testProfileId) {
            $validated = $request->validate([
                'test_profile_id' => ['required', 'exists:test_profiles,id'],
                'candidate_name' => ['required', 'string', 'max:255'],
                'candidate_cnic' => ['nullable', 'string', 'max:15'],
                'candidate_id' => ['nullable', 'exists:candidates,id'],
            ]);

            $profile = TestProfile::with('categories')->findOrFail($validated['test_profile_id']);

            try {
                $test = $this->testService->generateFromProfile(
                    $profile,
                    $validated['candidate_name'],
                    $validated['candidate_cnic'] ?? null,
                    $validated['candidate_id'] ?? null,
                );

                return response()->json([
                    'message' => 'Test generated successfully',
                    'data' => new TestResource($test),
                ], 201);
            } catch (InsufficientQuestionsException $e) {
                return response()->json(['message' => $e->getMessage()], 422);
            } catch (\InvalidArgumentException $e) {
                return response()->json(['message' => $e->getMessage()], 422);
            } catch (\RuntimeException $e) {
                return response()->json(['message' => $e->getMessage()], 500);
            }
        }

        $validated = $request->validate([
            'candidate_name' => ['required', 'string', 'max:255'],
            'candidate_cnic' => ['nullable', 'string', 'max:15'],
            'candidate_id' => ['nullable', 'exists:candidates,id'],
            'categories' => ['required', 'array', 'min:1'],
            'categories.*.category_id' => ['required', 'exists:categories,id'],
            'categories.*.count' => ['required', 'integer', 'min:1'],
            'duration_minutes' => ['required', 'integer', 'min:1'],
        ]);

        try {
            $test = $this->testService->generate(
                $validated['candidate_name'],
                $validated['candidate_cnic'] ?? null,
                $validated['categories'],
                $validated['duration_minutes'],
                null,
                $validated['candidate_id'] ?? null,
            );

            return response()->json([
                'message' => 'Test generated successfully',
                'data' => new TestResource($test),
            ], 201);
        } catch (InsufficientQuestionsException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 500);
        }
    }

    /**
     * One test per selected person from a profile (e.g. an appraisal round for a department).
     * Each person is generated independently: a failure for one doesn't stop the rest.
     */
    public function generateBulk(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'test_profile_id' => ['required', 'exists:test_profiles,id'],
            'candidate_ids' => ['required', 'array', 'min:1', 'max:200'],
            'candidate_ids.*' => ['integer', 'distinct', 'exists:candidates,id'],
        ]);

        $profile = TestProfile::with('categories')->findOrFail($validated['test_profile_id']);
        $people = Candidate::whereIn('id', $validated['candidate_ids'])->orderBy('name')->get();

        $results = $people->map(function (Candidate $person) use ($profile) {
            try {
                $test = $this->testService->generateFromProfile($profile, $person->name, $person->cnic, $person->id);

                return [
                    'candidate_id' => $person->id,
                    'name' => $person->name,
                    'employee_id' => $person->employee_id,
                    'test' => ['id' => $test->id, 'test_id' => $test->test_id, 'expires_at' => $test->expires_at],
                    'error' => null,
                ];
            } catch (InsufficientQuestionsException|\InvalidArgumentException $e) {
                return [
                    'candidate_id' => $person->id,
                    'name' => $person->name,
                    'employee_id' => $person->employee_id,
                    'test' => null,
                    'error' => $e->getMessage(),
                ];
            }
        });

        return response()->json([
            'created' => $results->whereNotNull('test')->count(),
            'failed' => $results->whereNotNull('error')->count(),
            'results' => $results->values(),
        ], 201);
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
