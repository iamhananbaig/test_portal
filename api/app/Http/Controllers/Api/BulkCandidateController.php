<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Candidate;
use App\Models\Lookup;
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
 * Bulk add / update of people from a spreadsheet: download a template pre-filled with everyone (or a
 * blank one), edit or add rows, upload, preview the changes, apply. Rows with a Person # (or matching
 * an existing employee ID / CNIC) update that person; rows without one become new people.
 * Employee ID changes are written to the ID history like any other change.
 */
class BulkCandidateController extends Controller
{
    private const HEADERS = ['Person #', 'Name', 'CNIC', 'Employee ID', 'Department', 'Designation', 'Status', 'Email', 'Phone'];

    /** Spreadsheet column → person field (Name is only applied to new people). */
    private const COLUMNS = [
        'CNIC' => 'cnic', 'Employee ID' => 'employee_id', 'Department' => 'department', 'Designation' => 'designation',
        'Status' => 'employment_status', 'Email' => 'email', 'Phone' => 'phone',
    ];

    private const FIELDS = ['cnic', 'employee_id', 'department', 'designation', 'employment_status', 'email', 'phone'];

    public function __construct(
        private EmploymentService $employment,
    ) {}

    public function template(Request $request): StreamedResponse
    {
        $people = $request->boolean('blank') ? collect() : Candidate::query()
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
                    $p->id, $p->name, $p->cnic, $p->employee_id, $p->department, $p->designation, $p->employment_status, $p->email, $p->phone,
                ])));
            }
            $writer->close();
            readfile($path);
            unlink($path);
        }, $request->boolean('blank') ? 'people-bulk-add.xlsx' : 'people-bulk-update.xlsx', ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
    }

    /** Read the file and report, per row, who it matches and what would change. Nothing is saved. */
    public function preview(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'mimes:xlsx,csv', 'max:10240'],
            'add_missing_lists' => ['sometimes', 'boolean'],
        ]);

        $rows = $this->readRows($request->file('file'));

        return response()->json($this->analyse($rows, $request->boolean('add_missing_lists')));
    }

    /** Apply rows from a preview. Re-validated server-side; rows with problems are skipped. */
    public function apply(Request $request): JsonResponse
    {
        $request->validate([
            'rows' => ['required', 'array', 'min:1'],
            'rows.*.row' => ['required', 'integer'],
            'rows.*.person_id' => ['nullable', 'integer'],
            'rows.*.is_new' => ['sometimes', 'boolean'],
            'rows.*.name' => ['nullable', 'string'],
            'rows.*.values' => ['required', 'array'],
            'add_missing_lists' => ['sometimes', 'boolean'],
        ]);
        $addMissingLists = $request->boolean('add_missing_lists');

        // Only rows the preview matched to a person, or marked as new, can be applied.
        $input = collect($request->input('rows'))
            ->filter(fn ($r) => filled($r['person_id'] ?? null) || ($r['is_new'] ?? false))
            ->map(fn ($r) => [
                'row' => (int) $r['row'],
                'person_id' => filled($r['person_id'] ?? null) ? (int) $r['person_id'] : null,
                'is_new' => blank($r['person_id'] ?? null),
                'employee_id_lookup' => null,
                'cnic_lookup' => null,
                'name' => $r['name'] ?? null,
                'values' => collect($r['values'])->only(self::FIELDS)->all(),
            ]);

        $analysis = $this->analyse($input, $addMissingLists);
        $applied = 0;
        $created = 0;

        DB::transaction(function () use ($analysis, $addMissingLists, $request, &$applied, &$created) {
            if ($addMissingLists) {
                foreach ($analysis['new_lookups'] as $type => $names) {
                    foreach ($names as $name) {
                        Lookup::firstOrCreate(['type' => $type, 'name' => $name], ['is_active' => true]);
                    }
                }
            }

            foreach ($analysis['rows'] as $row) {
                if ($row['errors'] || ! $row['changes']) {
                    continue;
                }
                $userId = $request->user()?->id;
                if ($row['is_new']) {
                    $values = collect($row['changes'])->map(fn ($c) => $c['to']);
                    $person = Candidate::create(['name' => $row['name'], ...$values->except('employee_id')->all()]);
                    if (filled($values['employee_id'] ?? null)) {
                        $this->employment->changeEmployeeId($person, $values['employee_id'], 'Bulk add', $userId);
                    }
                    $created++;

                    continue;
                }
                $person = Candidate::findOrFail($row['person_id']);
                foreach ($row['changes'] as $field => $change) {
                    if ($field === 'employee_id') {
                        $this->employment->setEmployeeId($person, $change['to'], 'Bulk update', $userId);
                    } else {
                        $person->{$field} = $change['to'];
                    }
                }
                $person->save();
                $applied++;
            }
        });

        $done = $applied + $created;

        return response()->json([
            'applied' => $applied,
            'created' => $created,
            'skipped' => count($request->input('rows')) - $done - collect($analysis['rows'])->filter(fn ($r) => ! $r['errors'] && ! $r['changes'])->count(),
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
                foreach (self::COLUMNS as $header => $field) {
                    $v = $get($header);
                    if ($v !== null) {
                        $values[$field] = $v === '' ? null : ($field === 'employment_status' ? mb_strtolower($v) : $v);
                    }
                }

                $rows->push([
                    'row' => $index,
                    'person_id' => is_numeric($get('Person #')) ? (int) $get('Person #') : null,
                    'is_new' => false,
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
     * Match each row to a person (or mark it as a new person) and work out the field changes and any
     * problems. Department / designation names are matched case-insensitively to the managed lists;
     * with $addMissingLists, names not in a list are reported under new_lookups instead of as errors.
     *
     * @return array{rows: array<int, array<string, mixed>>, matched: int, new: int, changed: int, errors: int, new_lookups: array<string, list<string>>}
     */
    private function analyse(Collection $rows, bool $addMissingLists = false): array
    {
        $people = Candidate::query()
            ->whereIn('id', $rows->pluck('person_id')->filter())
            ->orWhereIn('employee_id', $rows->pluck('employee_id_lookup')->filter())
            ->orWhereIn('cnic', $rows->pluck('cnic_lookup')->filter())
            ->get();

        /** @var array<string, array<string, string>> $lists type => [lowercase name => stored name] */
        $lists = collect(Lookup::TYPES)->mapWithKeys(fn ($type) => [
            $type => Lookup::where('type', $type)->pluck('name')->mapWithKeys(fn ($n) => [mb_strtolower($n) => $n])->all(),
        ])->all();
        $newLookups = array_fill_keys(Lookup::TYPES, []);

        // Names of new rows that already exist, so possible duplicates can be flagged (not blocked).
        $existingNames = Candidate::whereIn('name', $rows->filter(fn ($r) => blank($r['person_id']))->pluck('name')->filter())
            ->pluck('name')->map(fn ($n) => mb_strtolower($n))->flip();

        // Final employee IDs / CNICs across the file, to catch duplicates within the upload.
        $claimed = ['employee_id' => [], 'cnic' => []];

        $result = $rows->map(function (array $row) use ($people, $existingNames, $addMissingLists, &$lists, &$newLookups, &$claimed) {
            // Match by Person #; without it, by a non-blank employee ID, then CNIC (never by "blank",
            // which would match everyone who has none). No Person # and no match → a new person.
            $person = null;
            if (filled($row['person_id'])) {
                $person = $people->firstWhere('id', $row['person_id']);
            } elseif (! ($row['is_new'] ?? false)) {
                $person = (filled($row['employee_id_lookup']) ? $people->firstWhere('employee_id', $row['employee_id_lookup']) : null)
                    ?? (filled($row['cnic_lookup']) ? $people->firstWhere('cnic', $row['cnic_lookup']) : null);
            }
            $isNew = ! $person && blank($row['person_id']);

            if (! $person && ! $isNew) {
                return [
                    'row' => $row['row'], 'person_id' => null, 'is_new' => false, 'name' => $row['name'] ?? null,
                    'changes' => [], 'values' => $row['values'], 'warnings' => [],
                    'errors' => ['No person with this Person # (keep the column from the template, or leave it blank to add someone new).'],
                ];
            }

            $errors = [];
            $values = $row['values'];
            $name = $isNew ? trim((string) ($row['name'] ?? '')) : $person->name;

            // Use the list's spelling; unknown names are either new list entries or errors.
            foreach (Lookup::TYPES as $type) {
                if (! filled($values[$type] ?? null)) {
                    continue;
                }
                $stored = $lists[$type][mb_strtolower($values[$type])] ?? null;
                if ($stored !== null) {
                    $values[$type] = $stored;
                } elseif ($addMissingLists && mb_strlen($values[$type]) <= 255) {
                    $newLookups[$type][] = $values[$type];
                    $lists[$type][mb_strtolower($values[$type])] = $values[$type];
                } else {
                    $errors[] = ucfirst($type)." \"{$values[$type]}\" is not in the list — add it under Departments & designations first, or tick \"Add missing departments and designations\".";
                }
            }

            $changes = [];
            if ($isNew) {
                $changes['name'] = ['from' => null, 'to' => $name];
                foreach ($values as $field => $value) {
                    if (filled($value)) {
                        $changes[$field] = ['from' => null, 'to' => $value];
                    }
                }
            } else {
                foreach ($values as $field => $value) {
                    $current = $person->{$field};
                    if ((string) $current !== (string) $value) {
                        $changes[$field] = ['from' => $current, 'to' => $value];
                    }
                }
            }

            $validator = validator(['name' => $name, ...$values], [
                'name' => ['required', 'string', 'max:255'],
                'cnic' => ['nullable', 'regex:/^\d{5}-\d{7}-\d$/', Rule::unique('candidates', 'cnic')->ignore($person?->id)],
                'employee_id' => ['nullable', 'string', 'max:50', Rule::unique('candidates', 'employee_id')->ignore($person?->id)],
                'employment_status' => ['nullable', Rule::in(Candidate::STATUSES)],
                'email' => ['nullable', 'email', 'max:255'],
                'phone' => ['nullable', 'string', 'max:20'],
            ], [
                'name.required' => 'Name is required for a new person.',
                'cnic.regex' => 'CNIC must look like 35202-1234567-1.',
                'cnic.unique' => 'CNIC already belongs to someone else.',
                'employee_id.unique' => 'Employee ID already belongs to someone else.',
                'employment_status.in' => 'Status must be candidate, probation, confirmed or left.',
                'email.email' => 'Email is not a valid address.',
                'phone.max' => 'Phone must be at most 20 characters.',
            ]);
            $errors = [...$errors, ...$validator->errors()->all()];

            if ($isNew && ($values['employment_status'] ?? null) === Candidate::STATUS_LEFT) {
                $errors[] = 'New people can\'t be added as left — add them, then mark them as left on their page.';
            }

            $finalOf = fn (string $key) => array_key_exists($key, $values) ? $values[$key] : $person?->{$key};
            if (filled($finalOf('employee_id')) && blank($finalOf('cnic'))) {
                $errors[] = 'CNIC is required for anyone with an employee ID.';
            }

            $warnings = $isNew && $name !== '' && $existingNames->has(mb_strtolower($name))
                ? ["Someone named {$name} already exists — this adds another person. Use their Person # instead to update them."]
                : [];

            $owner = $person->id ?? 'row-'.$row['row'];
            foreach (['employee_id', 'cnic'] as $key) {
                $final = $finalOf($key);
                if ($final !== null && $final !== '') {
                    if (isset($claimed[$key][$final]) && $claimed[$key][$final] !== $owner) {
                        $errors[] = ($key === 'cnic' ? 'CNIC' : 'Employee ID')." {$final} appears on more than one row.";
                    }
                    $claimed[$key][$final] = $owner;
                }
            }

            return [
                'row' => $row['row'],
                'person_id' => $person?->id,
                'is_new' => $isNew,
                'name' => $name,
                'changes' => $changes,
                'values' => $values,
                'errors' => $errors,
                'warnings' => $warnings,
            ];
        })->values();

        return [
            'rows' => $result->all(),
            'matched' => $result->whereNotNull('person_id')->count(),
            'new' => $result->filter(fn ($r) => $r['is_new'] && ! $r['errors'])->count(),
            'changed' => $result->filter(fn ($r) => ! $r['is_new'] && $r['changes'] && ! $r['errors'])->count(),
            'errors' => $result->filter(fn ($r) => $r['errors'])->count(),
            'new_lookups' => array_map(fn ($names) => array_values(array_unique($names)), $newLookups),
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
