<?php

namespace App\Services;

use App\Models\Test;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Appraisal report: scores per employee over a date range. Only employees with an employee ID are
 * included (hiring-stage candidates are not), and only graded tests count; tests still waiting for
 * descriptive marking are counted separately so nothing is silently left out. The practical Excel
 * score is shown alongside but never included in the averages.
 */
class PerformanceReportService
{
    /**
     * @param  array{from: string, to: string, department?: ?string, designation?: ?string, employment_status?: ?string, search?: ?string}  $filters
     * @return array<string, mixed>
     */
    public function build(array $filters): array
    {
        $from = CarbonImmutable::parse($filters['from'])->startOfDay();
        $to = CarbonImmutable::parse($filters['to'])->endOfDay();
        $query = Test::query()
            ->with(['result', 'candidate'])
            ->whereBetween('submitted_at', [$from, $to])
            ->whereIn('status', ['completed', 'pending_review'])
            // Employees only: a person counts once they have an employee ID.
            ->whereHas('candidate', fn ($c) => $c->whereNotNull('employee_id'));

        $query->when(filled($filters['department'] ?? null), fn ($q) => $q->whereHas('candidate', fn ($c) => $c->where('department', $filters['department'])))
            ->when(filled($filters['designation'] ?? null), fn ($q) => $q->whereHas('candidate', fn ($c) => $c->where('designation', $filters['designation'])))
            ->when(filled($filters['employment_status'] ?? null), fn ($q) => $q->whereHas('candidate', fn ($c) => $c->where('employment_status', $filters['employment_status'])));

        if (filled($filters['search'] ?? null)) {
            $like = '%'.str_replace(['%', '_'], ['\\%', '\\_'], trim($filters['search'])).'%';
            $query->where(fn ($q) => $q->where('test_id', 'like', $like)
                ->orWhereHas('candidate', fn ($c) => $c->where('name', 'like', $like)
                    ->orWhere('employee_id', 'like', $like)
                    ->orWhere('cnic', 'like', $like)
                    ->orWhereHas('employeeIdChanges', fn ($h) => $h->where('old_employee_id', 'like', $like))));
        }

        $tests = $query->orderBy('submitted_at')->get();
        $graded = $tests->where('status', 'completed');
        $categoryScores = $this->categoryScores($graded->pluck('id'));

        $testRows = $graded->map(fn (Test $t) => [
            'id' => $t->id,
            'test_id' => $t->test_id,
            'candidate_id' => $t->candidate_id,
            'name' => $t->candidate->name,
            'employee_id' => $t->candidate->employee_id,
            'department' => $t->candidate->department,
            'designation' => $t->candidate->designation,
            'submitted_at' => $t->submitted_at,
            'total_marks' => (float) $t->total_marks,
            'obtained_marks' => (float) ($t->result?->total_obtained ?? 0),
            'percent' => $this->percent($t->result?->total_obtained, $t->total_marks),
            'pass_percent' => $t->pass_percent,
            'passed' => $t->passed(),
            'categories' => $categoryScores->get($t->id, collect())->map(fn ($c) => $this->percent($c['obtained'], $c['total']))->all(),
        ])->values();

        $categories = $categoryScores->flatMap(fn ($byCat) => $byCat->keys())->unique()->sort()->values();

        $people = $graded
            ->groupBy('candidate_id')
            ->map(function (Collection $personTests) use ($categoryScores, $categories) {
                /** @var Test $latest */
                $latest = $personTests->sortBy('submitted_at')->last();
                $person = $latest->candidate;
                $pcts = $personTests->map(fn (Test $t) => $this->percent($t->result?->total_obtained, $t->total_marks))->filter(fn ($p) => $p !== null);

                $byCategory = $categories->mapWithKeys(function ($name) use ($personTests, $categoryScores) {
                    $obtained = 0.0;
                    $total = 0.0;
                    foreach ($personTests as $t) {
                        $c = $categoryScores->get($t->id)?->get($name);
                        if ($c) {
                            $obtained += $c['obtained'];
                            $total += $c['total'];
                        }
                    }

                    return [$name => $total > 0 ? round($obtained / $total * 100, 1) : null];
                });

                return [
                    'candidate_id' => $person->id,
                    'name' => $person->name,
                    'cnic' => $person->cnic,
                    'employee_id' => $person->employee_id,
                    'department' => $person->department,
                    'designation' => $person->designation,
                    'employment_status' => $person->employment_status,
                    // Shown for reference only; never part of the averages.
                    'excel_score' => $person->excel_score !== null ? (float) $person->excel_score : null,
                    'tests_count' => $personTests->count(),
                    'passed_count' => $personTests->filter(fn (Test $t) => $t->passed() === true)->count(),
                    'failed_count' => $personTests->filter(fn (Test $t) => $t->passed() === false)->count(),
                    'average_percent' => $pcts->isNotEmpty() ? round($pcts->avg(), 1) : null,
                    'best_percent' => $pcts->max(),
                    'latest_percent' => $this->percent($latest->result?->total_obtained, $latest->total_marks),
                    'latest_at' => $latest->submitted_at,
                    'categories' => $byCategory->all(),
                ];
            })
            ->sortByDesc('average_percent')
            ->values();

        $allPcts = $testRows->pluck('percent')->filter(fn ($p) => $p !== null);
        $judged = $testRows->filter(fn ($t) => $t['passed'] !== null);

        // Department comparison: average of each employee's average, so busy people don't dominate.
        $departments = $people
            ->groupBy(fn ($p) => $p['department'] ?? 'No department')
            ->map(function (Collection $members, string $name) use ($testRows) {
                $ids = $members->pluck('candidate_id');
                $deptTests = $testRows->whereIn('candidate_id', $ids);
                $avgs = $members->pluck('average_percent')->filter(fn ($p) => $p !== null);
                $deptJudged = $deptTests->filter(fn ($t) => $t['passed'] !== null);

                return [
                    'department' => $name,
                    'people' => $members->count(),
                    'tests' => $deptTests->count(),
                    'average_percent' => $avgs->isNotEmpty() ? round($avgs->avg(), 1) : null,
                    'pass_rate' => $deptJudged->isNotEmpty() ? round($deptJudged->where('passed', true)->count() / $deptJudged->count() * 100, 1) : null,
                ];
            })
            ->sortByDesc('average_percent')
            ->values();

        return [
            'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'summary' => [
                'people' => $people->count(),
                'tests' => $graded->count(),
                'pending_review' => $tests->where('status', 'pending_review')->count(),
                'average_percent' => $allPcts->isNotEmpty() ? round($allPcts->avg(), 1) : null,
                'pass_rate' => $judged->isNotEmpty() ? round($judged->where('passed', true)->count() / $judged->count() * 100, 1) : null,
            ],
            'departments' => $departments->all(),
            'categories' => $categories->all(),
            'people' => $people->all(),
            'tests' => $testRows->all(),
        ];
    }

    /**
     * Obtained / total marks per category for each test (MCQ and marked descriptive answers).
     *
     * @param  Collection<int, int>  $testIds
     * @return Collection<int, Collection<string, array{obtained: float, total: float}>>
     */
    private function categoryScores(Collection $testIds): Collection
    {
        if ($testIds->isEmpty()) {
            return collect();
        }

        return DB::table('test_questions as tq')
            ->join('categories as c', 'c.id', '=', 'tq.category_id')
            ->leftJoin('candidate_answers as ca', function ($j) {
                $j->on('ca.test_id', '=', 'tq.test_id')->on('ca.question_id', '=', 'tq.question_id');
            })
            ->whereIn('tq.test_id', $testIds)
            ->groupBy('tq.test_id', 'c.name')
            ->select('tq.test_id', 'c.name as category')
            ->selectRaw('SUM(tq.question_marks) as total, SUM(COALESCE(ca.awarded_marks, 0)) as obtained')
            ->get()
            ->groupBy('test_id')
            ->map(fn (Collection $rows) => $rows->mapWithKeys(fn ($r) => [
                $r->category => ['obtained' => (float) $r->obtained, 'total' => (float) $r->total],
            ]));
    }

    private function percent(mixed $obtained, mixed $total): ?float
    {
        $total = (float) $total;

        return $total > 0 ? round((float) $obtained / $total * 100, 1) : null;
    }
}
