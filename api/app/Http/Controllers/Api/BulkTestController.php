<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Candidate;
use App\Models\Test;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;

/**
 * Bulk test issuing, step 1: turn a pasted list of employee IDs, or an Excel / CSV file with an
 * "Employee ID" column, into the matching people. Step 2 is the existing /tests/generate-bulk.
 */
class BulkTestController extends Controller
{
    private const MAX_IDS = 500;

    public function resolve(Request $request): JsonResponse
    {
        $request->validate([
            'employee_ids' => ['required_without:file', 'nullable', 'string', 'max:50000'],
            'file' => ['required_without:employee_ids', 'nullable', 'file', 'mimes:xlsx,csv,txt', 'max:5120'],
        ], [
            'file.mimes' => 'Upload an Excel (.xlsx) or CSV file.',
            'employee_ids.required_without' => 'Paste employee IDs or upload a file.',
        ]);

        $ids = $request->hasFile('file')
            ? $this->idsFromFile($request->file('file'))
            : $this->idsFromText($request->input('employee_ids'));

        if ($ids->isEmpty()) {
            return response()->json(['message' => 'No employee IDs found. Put them one per line, or in an "Employee ID" column.'], 422);
        }

        // Repeated IDs are reported once; matching ignores case and surrounding spaces.
        $keyed = $ids->groupBy(fn ($id) => mb_strtolower($id));
        $duplicates = $keyed->filter(fn ($group) => $group->count() > 1)->map(fn ($group) => $group->first())->values();
        $unique = $keyed->map(fn ($group) => $group->first())->values();

        if ($unique->count() > self::MAX_IDS) {
            return response()->json(['message' => 'At most '.self::MAX_IDS." people at a time ({$unique->count()} given). Split the list."], 422);
        }

        $people = Candidate::whereIn('employee_id', $unique)->get()->keyBy(fn ($p) => mb_strtolower($p->employee_id));

        $busy = Test::whereIn('candidate_id', $people->pluck('id'))
            ->where(fn ($q) => $q->where('status', 'in_progress')
                ->orWhere(fn ($q) => $q->where('status', 'ready')->where('expires_at', '>', now())))
            ->pluck('test_id', 'candidate_id');

        $matched = collect();
        $left = collect();
        $notFound = collect();

        foreach ($unique as $id) {
            $person = $people->get(mb_strtolower($id));
            if (! $person) {
                $notFound->push($id);
            } elseif ($person->employment_status === Candidate::STATUS_LEFT) {
                $left->push(['employee_id' => $person->employee_id, 'name' => $person->name]);
            } else {
                $warnings = [];
                if (blank($person->cnic)) {
                    $warnings[] = 'No CNIC: can only use the Test ID, not employee sign-in.';
                }
                if ($busy->has($person->id)) {
                    $warnings[] = "Already has an unfinished test ({$busy[$person->id]}).";
                }
                $matched->push(['person' => new CandidateResource($person), 'warnings' => $warnings]);
            }
        }

        return response()->json([
            'people' => $matched->values(),
            'not_found' => $notFound->values(),
            'left' => $left->values(),
            'duplicates' => $duplicates,
        ]);
    }

    /** IDs separated by new lines, commas, semicolons, tabs or spaces (as pasted from Excel or chat). */
    private function idsFromText(?string $text): Collection
    {
        return collect(preg_split('/[\s,;]+/u', (string) $text))
            ->map(fn ($id) => trim($id, " \t\n\r\0\x0B\"'"))
            ->filter(fn ($id) => $id !== '' && mb_strlen($id) <= 50)
            ->values();
    }

    /**
     * The "Employee ID" column of the first sheet. Without that header, the first column is used
     * (and a first row that isn't an ID, like "ID" or "Emp No", is skipped as a header).
     */
    private function idsFromFile(UploadedFile $file): Collection
    {
        $reader = in_array(strtolower($file->getClientOriginalExtension()), ['csv', 'txt'], true) ? new CsvReader : new XlsxReader;
        $reader->open($file->getRealPath());
        $rows = collect();

        foreach ($reader->getSheetIterator() as $sheet) {
            foreach ($sheet->getRowIterator() as $row) {
                $rows->push(array_map(fn ($c) => $this->text($c->getValue()), $row->cells));
                if ($rows->count() > self::MAX_IDS * 2) {
                    break;
                }
            }
            break; // first sheet only
        }
        $reader->close();

        if ($rows->isEmpty()) {
            return collect();
        }

        $header = array_map(fn ($h) => preg_replace('/[^a-z]/', '', mb_strtolower($h)), $rows->first());
        $column = array_search('employeeid', $header, true);

        if ($column !== false) {
            $values = $rows->slice(1)->map(fn ($r) => $r[$column] ?? '');
        } else {
            $values = $rows->map(fn ($r) => $r[0] ?? '');
            // A label in the first cell ("ID", "Emp No", "Employee") rather than an ID.
            if (preg_match('/^(emp|employee|staff|id\b|code)/i', (string) $values->first()) && ! preg_match('/\d/', (string) $values->first())) {
                $values = $values->slice(1);
            }
        }

        return $values->map(fn ($v) => trim($v))->filter(fn ($v) => $v !== '' && mb_strlen($v) <= 50)->values();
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
