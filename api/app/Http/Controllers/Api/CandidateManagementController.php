<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\ChangeEmployeeIdRequest;
use App\Http\Requests\ConfirmEmploymentRequest;
use App\Http\Requests\HireCandidateRequest;
use App\Http\Requests\LeaveEmploymentRequest;
use App\Http\Requests\StoreCandidateRequest;
use App\Http\Requests\UpdateCandidateRequest;
use App\Http\Requests\UpdateExcelScoreRequest;
use App\Models\Candidate;
use App\Models\Test;
use App\Services\EmploymentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\ResourceCollection;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

class CandidateManagementController extends Controller
{
    private const PROFILE_FIELDS = [
        'name', 'cnic', 'department', 'designation', 'employment_status', 'hired_on', 'confirmed_on',
        'left_on', 'leaving_reason', 'leaving_remarks', 'email', 'phone',
    ];

    public function __construct(
        private EmploymentService $employment,
    ) {}

    public function index(Request $request): ResourceCollection
    {
        $query = Candidate::withCount('tests');

        if ($request->filled('search')) {
            $search = str_replace(['%', '_'], ['\\%', '\\_'], $request->input('search'));
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('cnic', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('phone', 'like', "%{$search}%")
                    ->orWhere('employee_id', 'like', "%{$search}%")
                    // Old employee IDs (e.g. a probation ID) still find the person.
                    ->orWhereHas('employeeIdChanges', fn ($h) => $h->where('old_employee_id', 'like', "%{$search}%"));
            });
        }

        if ($request->filled('employment_status')) {
            $query->where('employment_status', $request->input('employment_status'));
        }

        if ($request->filled('department')) {
            $query->where('department', $request->input('department'));
        }

        $candidates = $query->latest()->paginate(min((int) $request->input('per_page', 15), 100));

        return CandidateResource::collection($candidates);
    }

    public function store(StoreCandidateRequest $request): JsonResponse
    {
        $candidate = Candidate::create($request->only(self::PROFILE_FIELDS));

        if ($request->filled('employee_id')) {
            $this->employment->changeEmployeeId(
                $candidate,
                $request->input('employee_id'),
                $request->input('employee_id_reason') ?: 'Added with employee ID',
                $request->user()?->id,
            );
        }

        return response()->json([
            'message' => 'Candidate created.',
            'data' => new CandidateResource($candidate),
        ], 201);
    }

    public function show(Candidate $candidate): JsonResponse
    {
        $candidate->load([
            'tests' => fn ($query) => $query->with('result')->latest(),
            'employeeIdChanges.changedBy:id,name',
        ]);

        $tests = $candidate->tests->map(fn ($test) => [
            'id' => $test->id,
            'test_id' => $test->test_id,
            'status' => $test->status,
            'total_marks' => (float) $test->total_marks,
            'obtained_marks' => $test->result ? (float) $test->result->total_obtained : null,
            'mcq_marks' => $test->result ? (float) $test->result->mcq_marks : null,
            'descriptive_marks' => $test->result ? (float) $test->result->descriptive_marks : null,
            'created_at' => $test->created_at,
            'submitted_at' => $test->submitted_at,
        ]);

        $completedTests = $tests->filter(fn ($t) => $t['status'] === 'completed');
        $averageScore = $completedTests->isNotEmpty()
            ? round($completedTests->avg('obtained_marks'), 1)
            : null;

        return response()->json([
            'data' => [
                'id' => $candidate->id,
                'name' => $candidate->name,
                'cnic' => $candidate->cnic,
                'employee_id' => $candidate->employee_id,
                'department' => $candidate->department,
                'designation' => $candidate->designation,
                'employment_status' => $candidate->employment_status,
                'hired_on' => $candidate->hired_on?->toDateString(),
                'confirmed_on' => $candidate->confirmed_on?->toDateString(),
                'left_on' => $candidate->left_on?->toDateString(),
                'leaving_reason' => $candidate->leaving_reason,
                'leaving_remarks' => $candidate->leaving_remarks,
                'employee_id_history' => $candidate->employeeIdChanges->map(fn ($c) => [
                    'id' => $c->id,
                    'old_employee_id' => $c->old_employee_id,
                    'new_employee_id' => $c->new_employee_id,
                    'reason' => $c->reason,
                    'changed_by' => $c->changedBy?->name,
                    'changed_at' => $c->changed_at,
                ]),
                'email' => $candidate->email,
                'phone' => $candidate->phone,
                'cv_path' => $candidate->cv_path,
                'excel_score' => $candidate->excel_score !== null ? (float) $candidate->excel_score : null,
                'excel_remarks' => $candidate->excel_remarks,
                'tests' => $tests,
                'total_tests' => $candidate->tests->count(),
                'average_score' => $averageScore,
            ],
        ]);
    }

    public function update(UpdateCandidateRequest $request, Candidate $candidate): JsonResponse
    {
        $candidate->fill($request->only(self::PROFILE_FIELDS));

        if ($request->has('employee_id')) {
            $this->employment->setEmployeeId(
                $candidate,
                $request->input('employee_id'),
                $request->input('employee_id_reason') ?: 'Edited',
                $request->user()?->id,
            );
        }

        $candidate->save();

        return response()->json([
            'message' => 'Candidate updated.',
            'data' => new CandidateResource($candidate->fresh()),
        ]);
    }

    public function updateExcelScore(UpdateExcelScoreRequest $request, Candidate $candidate): JsonResponse
    {
        $candidate->update($request->only('excel_score', 'excel_remarks'));
        $candidate->refresh();

        return response()->json([
            'message' => 'Excel score updated.',
            'data' => [
                'excel_score' => $candidate->excel_score !== null ? (float) $candidate->excel_score : null,
                'excel_remarks' => $candidate->excel_remarks,
            ],
        ]);
    }

    public function hire(HireCandidateRequest $request, Candidate $candidate): JsonResponse
    {
        $this->employment->hire($candidate, $request->validated(), $request->user()?->id);

        return response()->json(['message' => 'Marked as hired.', 'data' => new CandidateResource($candidate->fresh())]);
    }

    public function confirm(ConfirmEmploymentRequest $request, Candidate $candidate): JsonResponse
    {
        $this->employment->confirm($candidate, $request->validated(), $request->user()?->id);

        return response()->json(['message' => 'Employment confirmed.', 'data' => new CandidateResource($candidate->fresh())]);
    }

    public function leave(LeaveEmploymentRequest $request, Candidate $candidate): JsonResponse
    {
        $this->employment->leave($candidate, $request->validated());

        return response()->json(['message' => 'Marked as left.', 'data' => new CandidateResource($candidate->fresh())]);
    }

    public function changeEmployeeId(ChangeEmployeeIdRequest $request, Candidate $candidate): JsonResponse
    {
        $this->employment->changeEmployeeId(
            $candidate,
            $request->input('employee_id'),
            $request->input('reason'),
            $request->user()?->id,
        );

        return response()->json(['message' => 'Employee ID changed.', 'data' => new CandidateResource($candidate->fresh())]);
    }

    /**
     * Tests not yet linked to anyone, best matches first, so tests taken before the person had a
     * record (e.g. their hiring test) can be attached. Matches on CNIC, name or Test ID.
     */
    public function linkableTests(Request $request, Candidate $candidate): JsonResponse
    {
        $search = trim((string) $request->input('search', ''));

        $query = Test::query()->with('result')->whereNull('candidate_id');

        if ($search !== '') {
            $like = '%'.str_replace(['%', '_'], ['\\%', '\\_'], $search).'%';
            $query->where(fn ($q) => $q->where('candidate_name', 'like', $like)
                ->orWhere('candidate_cnic', 'like', $like)
                ->orWhere('test_id', 'like', $like));
        } else {
            // No search: suggest tests whose name or CNIC matches this person.
            $query->where(function ($q) use ($candidate) {
                $q->where('candidate_name', $candidate->name);
                if ($candidate->cnic) {
                    $q->orWhere('candidate_cnic', $candidate->cnic);
                }
            });
        }

        $tests = $query->latest()->limit(50)->get()->map(fn (Test $t) => [
            'id' => $t->id,
            'test_id' => $t->test_id,
            'candidate_name' => $t->candidate_name,
            'candidate_cnic' => $t->candidate_cnic,
            'status' => $t->status,
            'total_marks' => (float) $t->total_marks,
            'obtained_marks' => $t->result ? (float) $t->result->total_obtained : null,
            'created_at' => $t->created_at,
            'cnic_matches' => $candidate->cnic !== null && $t->candidate_cnic === $candidate->cnic,
        ]);

        return response()->json(['data' => $tests]);
    }

    public function linkTests(Request $request, Candidate $candidate): JsonResponse
    {
        $validated = $request->validate([
            'test_ids' => ['required', 'array', 'min:1'],
            'test_ids.*' => ['integer', 'exists:tests,id'],
        ]);

        // Only unlinked tests: moving a test between two people must be an explicit unlink first.
        $linked = Test::whereIn('id', $validated['test_ids'])
            ->whereNull('candidate_id')
            ->update(['candidate_id' => $candidate->id]);

        return response()->json(['message' => "{$linked} test(s) linked.", 'linked' => $linked]);
    }

    public function unlinkTest(Candidate $candidate, Test $test): JsonResponse
    {
        abort_unless($test->candidate_id === $candidate->id, 404);

        $test->update(['candidate_id' => null]);

        return response()->json(['message' => 'Test unlinked.']);
    }

    /** Distinct departments and designations already in use, for form suggestions and filters. */
    public function meta(): JsonResponse
    {
        $distinct = fn (string $column) => Candidate::query()
            ->whereNotNull($column)
            ->where($column, '!=', '')
            ->distinct()
            ->orderBy($column)
            ->pluck($column);

        return response()->json([
            'departments' => $distinct('department'),
            'designations' => $distinct('designation'),
        ]);
    }

    public function destroy(Candidate $candidate): JsonResponse
    {
        if ($candidate->cv_path) {
            Storage::disk('uploads')->delete($candidate->cv_path);
        }

        $candidate->delete();

        return response()->json(['message' => 'Candidate deleted.']);
    }

    public function uploadCv(Request $request, Candidate $candidate): JsonResponse
    {
        $request->validate([
            'cv' => ['required', 'file', 'mimes:pdf,doc,docx', 'max:5120'],
        ]);

        if ($candidate->cv_path) {
            Storage::disk('uploads')->delete($candidate->cv_path);
        }

        $file = $request->file('cv');
        $filename = Str::uuid().'.'.$file->getClientOriginalExtension();
        $path = $file->storeAs('cvs', $filename, 'uploads');
        $candidate->update(['cv_path' => $path]);

        return response()->json(['cv_path' => $path]);
    }

    public function downloadCv(Candidate $candidate): StreamedResponse
    {
        abort_unless($candidate->cv_path, 404);

        return Storage::disk('uploads')->download(
            $candidate->cv_path,
            basename($candidate->cv_path),
        );
    }
}
