<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Candidate;
use App\Services\PerformanceReportService;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer as XlsxWriter;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ReportController extends Controller
{
    public function __construct(
        private PerformanceReportService $reports,
    ) {}

    public function performance(Request $request): JsonResponse
    {
        return response()->json($this->reports->build($this->filters($request)));
    }

    /**
     * Excel workbook with two sheets: "Summary" (each employee's average for the period) and
     * "Test-wise scores" (every graded test of every employee).
     */
    public function performanceExport(Request $request): StreamedResponse
    {
        $filters = $this->filters($request);
        $report = $this->reports->build($filters);
        $categories = $report['categories'];
        $filename = "appraisal-scores-{$report['range']['from']}-to-{$report['range']['to']}.xlsx";

        return response()->streamDownload(function () use ($report, $filters, $categories) {
            $path = tempnam(sys_get_temp_dir(), 'perf_report_');
            $writer = new XlsxWriter;
            $writer->openToFile($path);

            $from = CarbonImmutable::parse($report['range']['from'])->format('d-M-Y');
            $to = CarbonImmutable::parse($report['range']['to'])->format('d-M-Y');
            $filterText = collect(['department' => 'Department', 'designation' => 'Designation', 'employment_status' => 'Status', 'search' => 'Search'])
                ->filter(fn ($label, $key) => filled($filters[$key]))
                ->map(fn ($label, $key) => "{$label}: {$filters[$key]}")
                ->implode(' · ');

            $writer->getCurrentSheet()->setName('Summary');
            $writer->addRow($this->row(["Appraisal test scores — {$from} to {$to}"]));
            $writer->addRow($this->row([$filterText ?: 'All employees with an employee ID']));
            $writer->addRow($this->row(["Average % is the mean of each graded test's percentage in the period. The Excel score is shown for reference and is NOT included in any average."]));
            $writer->addRow($this->row([]));
            $writer->addRow($this->row(array_merge(
                ['Employee ID', 'Name', 'Department', 'Designation', 'Status', 'Tests in period', 'Passed', 'Failed', 'Average %', 'Best %', 'Latest %', 'Latest test'],
                array_map(fn ($c) => "{$c} avg %", $categories),
                ['Excel score /20 (not in average)'],
            )));
            foreach ($report['people'] as $p) {
                $writer->addRow($this->row(array_merge(
                    [
                        $p['employee_id'], $p['name'], $p['department'], $p['designation'], ucfirst((string) $p['employment_status']),
                        $p['tests_count'], $p['passed_count'], $p['failed_count'], $p['average_percent'], $p['best_percent'], $p['latest_percent'], $this->date($p['latest_at']),
                    ],
                    array_map(fn ($c) => $p['categories'][$c] ?? null, $categories),
                    [$p['excel_score']],
                )));
            }
            $writer->addRow($this->row([]));
            $writer->addRow($this->row(['Employees', $report['summary']['people'], 'Graded tests', $report['summary']['tests'], 'Overall average %', $report['summary']['average_percent'], 'Pass rate %', $report['summary']['pass_rate']]));
            $writer->addRow($this->row([]));
            $writer->addRow($this->row(['By department', 'Employees', 'Tests', 'Average %', 'Pass rate %']));
            foreach ($report['departments'] as $d) {
                $writer->addRow($this->row([$d['department'], $d['people'], $d['tests'], $d['average_percent'], $d['pass_rate']]));
            }
            if ($report['summary']['pending_review'] > 0) {
                $writer->addRow($this->row(["{$report['summary']['pending_review']} test(s) in the period are still waiting for descriptive marking and are not included."]));
            }

            $writer->addNewSheetAndMakeItCurrent()->setName('Test-wise scores');
            $writer->addRow($this->row(array_merge(
                ['Employee ID', 'Name', 'Department', 'Designation', 'Test ID', 'Date', 'Marks', 'Out of', '%', 'Pass mark %', 'Result'],
                array_map(fn ($c) => "{$c} %", $categories),
            )));
            foreach (collect($report['tests'])->sortBy([['employee_id', 'asc'], ['submitted_at', 'asc']]) as $t) {
                $writer->addRow($this->row(array_merge(
                    [$t['employee_id'], $t['name'], $t['department'], $t['designation'], $t['test_id'], $this->date($t['submitted_at']), $t['obtained_marks'], $t['total_marks'], $t['percent'], $t['pass_percent'], $t['passed'] === null ? '' : ($t['passed'] ? 'Pass' : 'Fail')],
                    array_map(fn ($c) => $t['categories'][$c] ?? null, $categories),
                )));
            }

            $writer->close();
            readfile($path);
            unlink($path);
        }, $filename, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
    }

    /** @return array{from: string, to: string, department: ?string, designation: ?string, employment_status: ?string, search: ?string} */
    private function filters(Request $request): array
    {
        $validated = $request->validate([
            'from' => ['required', 'date'],
            'to' => ['required', 'date', 'after_or_equal:from'],
            'department' => ['nullable', 'string', 'max:255'],
            'designation' => ['nullable', 'string', 'max:255'],
            'employment_status' => ['nullable', Rule::in(Candidate::STATUSES)],
            'search' => ['nullable', 'string', 'max:255'],
        ]);

        return [
            'from' => $validated['from'],
            'to' => $validated['to'],
            'department' => $validated['department'] ?? null,
            'designation' => $validated['designation'] ?? null,
            'employment_status' => $validated['employment_status'] ?? null,
            'search' => $validated['search'] ?? null,
        ];
    }

    /** @param  array<int, mixed>  $values */
    private function row(array $values): Row
    {
        return new Row(array_map(fn ($v) => Cell::fromValue($v ?? ''), $values));
    }

    private function date(mixed $value): string
    {
        return $value instanceof CarbonInterface ? $value->format('d-M-Y') : (string) ($value ?? '');
    }
}
