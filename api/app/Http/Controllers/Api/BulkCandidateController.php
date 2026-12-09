<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Candidate;
use App\Services\EmploymentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use OpenSpout\Writer\XLSX\Writer as XlsxWriter;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Bulk update of employee details from a spreadsheet: download a template pre-filled with everyone,
 * edit Employee ID / Department / Designation / CNIC / Status, upload, preview the changes, apply.
 * Employee ID changes are written to the ID history like any other change.
 */
class BulkCandidateController extends Controller
{
    private const HEADERS = ['Person #', 'Name', 'CNIC', 'Employee ID', 'Department', 'Designation', 'Status'];

    private const FIELDS = ['cnic', 'employee_id', 'department', 'designation', 'employment_status'];

    public function __construct(
        private EmploymentService $employment,
    ) {}

    public function template(Request $request): StreamedResponse
    {
        $people = Candidate::query()
            ->when($request->filled('employment_status'), fn ($q) => $q->where('employment_status', $request->input('employment_status')))
            ->orderBy('name')
            ->get();

        return response()->streamDownload(function () use ($people) {
            $path = tempnam(sys_get_temp_dir(), 'bulk_people_');
            $writer = new XlsxWriter;
            $writer->openToFile($path);
            $writer->getCurrentSheet()->setName('People');
            $writer->addRow(new Row(array_map(fn ($h) => Cell::fromValue($h), self::HEADERS)));
            foreach ($people as $p) {
                $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v ?? ''), [
                    $p->id, $p->name, $p->cnic, $p->employee_id, $p->department, $p->designation, $p->employment_status,
                ])));
            }
            $writer->close();
            readfile($path);
            unlink($path);
        }, 'employees-bulk-update.xlsx', ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
    }

    /** Read the file and report, per row, who it matches and what would change. Nothing is saved. */
    public function preview(Request $request): JsonResponse
    {
        $request->validate(['file' => ['required', 'file', 'mimes:xlsx,csv', 'max:10240']]);

        $rows = $this->readRows($request->file('file'));

        return response()->json($this->analyse($rows));
    }

    /** Apply rows from a preview. Re-validated server-side; rows with problems are skipped. */
    public function apply(Request $request): JsonResponse
    {
        $request->validate([
            'rows' => ['required', 'array', 'min:1'],
            'rows.*.row' => ['required', 'integer'],
            'rows.*.person_id' => ['nullable', 'integer'],
            'rows.*.values' => ['required', 'array'],
        ]);

        // Only rows the preview matched to a person can be applied.
        $input = collect($request->input('rows'))->filter(fn ($r) => filled($r['person_id'] ?? null))->map(fn ($r) => [
            'row' => (int) $r['row'],
            'person_id' => $r['person_id'] ?? null,
            'employee_id_lookup' => null,
            'cnic_lookup' => null,
            'values' => collect($r['values'])->only(self::FIELDS)->all(),
        ]);

        $analysis = $this->analyse($input);
        $applied = 0;

        DB::transaction(function () use ($analysis, $request, &$applied) {
            foreach ($analysis['rows'] as $row) {
                if ($row['errors'] || ! $row['changes']) {
                    continue;
                }
                $person = Candidate::findOrFail($row['person_id']);
                foreach ($row['changes'] as $field => $change) {
                    if ($field === 'employee_id') {
                        $this->employment->setEmployeeId($person, $change['to'], 'Bulk update', $request->user()?->id);
                    } else {
                        $person->{$field} = $change['to'];
                    }
                }
                $person->save();
                $applied++;
            }
        });

        return response()->json([
            'applied' => $applied,
            'skipped' => count($request->input('rows')) - $applied - collect($analysis['rows'])->filter(fn ($r) => ! $r['errors'] && ! $r['changes'])->count(),
        ]);
    }

    /**
     * @return Collection<int, array{row: int, person_id: ?int, employee_id_lookup: ?string, cnic_lookup: ?string, values: array<string, ?string>}>
     */
    private function readRows($file): Collection
    {
        $reader = strtolower($file->getClientOriginalExtension()) === 'csv' ? new CsvReader : new XlsxReader;
        $reader->open($file->getRealPath());
        $rows = collect();

        foreach ($reader->getSheetIterator() as $sheet) {
            $index = 0;
            $columns = null;
            foreach ($sheet->getRowIterator() as $row) {
                $index++;
                $cells = array_map(fn ($c) => $this->text($c->getValue()), $row->cells);
                if ($columns === null) {
                    // Map headers by name so re-ordered or missing columns still work.
                    $columns = collect($cells)->mapWithKeys(fn ($h, $i) => [mb_strtolower($h) => $i]);

                    continue;
                }
                if (! array_filter($cells, fn ($v) => $v !== '')) {
                    continue;
                }
                $get = fn (string $header) => isset($columns[mb_strtolower($header)]) ? ($cells[$columns[mb_strtolower($header)]] ?? '') : null;

                $values = [];
                foreach (['CNIC' => 'cnic', 'Employee ID' => 'employee_id', 'Department' => 'department', 'Designation' => 'designation', 'Status' => 'employment_status'] as $header => $field) {
                    $v = $get($header);
                    if ($v !== null) {
                        $values[$field] = $v === '' ? null : ($field === 'employment_status' ? mb_strtolower($v) : $v);
                    }
                }

                $rows->push([
                    'row' => $index,
                    'person_id' => is_numeric($get('Person #')) ? (int) $get('Person #') : null,
                    'employee_id_lookup' => $values['employee_id'] ?? null,
                    'cnic_lookup' => $values['cnic'] ?? null,
                    'name' => $get('Name'),
                    'values' => $values,
                ]);
            }
            break; // first sheet only
        }
        $reader->close();

        return $rows;
    }

    /**
     * Match each row to a person and work out the field changes and any problems.
     *
     * @return array{rows: array<int, array<string, mixed>>, matched: int, changed: int, errors: int}
     */
    private function analyse(Collection $rows): array
    {
        $people = Candidate::query()
            ->whereIn('id', $rows->pluck('person_id')->filter())
            ->orWhereIn('employee_id', $rows->pluck('employee_id_lookup')->filter())
            ->orWhereIn('cnic', $rows->pluck('cnic_lookup')->filter())
            ->get();

        // Final employee IDs / CNICs across the file, to catch duplicates within the upload.
        $claimed = ['employee_id' => [], 'cnic' => []];

        $result = $rows->map(function (array $row) use ($people, &$claimed) {
            $errors = [];
            // Match by Person #; without it, by a non-blank employee ID or CNIC (never by "blank",
            // which would match everyone who has none).
            $person = match (true) {
                filled($row['person_id']) => $people->firstWhere('id', $row['person_id']),
                filled($row['employee_id_lookup']) => $people->firstWhere('employee_id', $row['employee_id_lookup']),
                filled($row['cnic_lookup']) => $people->firstWhere('cnic', $row['cnic_lookup']),
                default => null,
            };

            if (! $person) {
                return [
                    'row' => $row['row'], 'person_id' => null, 'name' => $row['name'] ?? null,
                    'changes' => [], 'values' => $row['values'],
                    'errors' => ['No matching person (keep the Person # column from the template).'],
                ];
            }

            $changes = [];
            foreach ($row['values'] as $field => $value) {
                $current = $person->{$field};
                if ((string) $current !== (string) $value) {
                    $changes[$field] = ['from' => $current, 'to' => $value];
                }
            }

            $validator = validator($row['values'], [
                'cnic' => ['nullable', 'regex:/^\d{5}-\d{7}-\d$/', Rule::unique('candidates', 'cnic')->ignore($person->id)],
                'employee_id' => ['nullable', 'string', 'max:50', Rule::unique('candidates', 'employee_id')->ignore($person->id)],
                'department' => ['nullable', 'string', 'max:255', Rule::exists('lookups', 'name')->where('type', 'department')],
                'designation' => ['nullable', 'string', 'max:255', Rule::exists('lookups', 'name')->where('type', 'designation')],
                'employment_status' => ['nullable', Rule::in(Candidate::STATUSES)],
            ], [
                'cnic.regex' => 'CNIC must look like 35202-1234567-1.',
                'cnic.unique' => 'CNIC already belongs to someone else.',
                'employee_id.unique' => 'Employee ID already belongs to someone else.',
                'employment_status.in' => 'Status must be candidate, probation, confirmed or left.',
                'department.exists' => 'Department is not in the list — add it under Settings first.',
                'designation.exists' => 'Designation is not in the list — add it under Settings first.',
            ]);
            $errors = $validator->errors()->all();

            $finalOf = fn (string $key) => array_key_exists($key, $row['values']) ? $row['values'][$key] : $person->{$key};
            if (filled($finalOf('employee_id')) && blank($finalOf('cnic'))) {
                $errors[] = 'CNIC is required for anyone with an employee ID.';
            }

            foreach (['employee_id', 'cnic'] as $key) {
                $final = $finalOf($key);
                if ($final !== null && $final !== '') {
                    if (isset($claimed[$key][$final]) && $claimed[$key][$final] !== $person->id) {
                        $errors[] = ($key === 'cnic' ? 'CNIC' : 'Employee ID')." {$final} appears on more than one row.";
                    }
                    $claimed[$key][$final] = $person->id;
                }
            }

            return [
                'row' => $row['row'],
                'person_id' => $person->id,
                'name' => $person->name,
                'changes' => $changes,
                'values' => $row['values'],
                'errors' => $errors,
            ];
        })->values();

        return [
            'rows' => $result->all(),
            'matched' => $result->whereNotNull('person_id')->count(),
            'changed' => $result->filter(fn ($r) => $r['changes'] && ! $r['errors'])->count(),
            'errors' => $result->filter(fn ($r) => $r['errors'])->count(),
        ];
    }

    private function text(mixed $value): string
    {
        return match (true) {
            $value === null => '',
            $value instanceof \DateTimeInterface => $value->format('Y-m-d'),
            is_float($value) && floor($value) === $value => (string) (int) $value,
            default => trim((string) $value),
        };
    }
}
