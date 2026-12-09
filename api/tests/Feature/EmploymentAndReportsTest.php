<?php

use App\Models\Candidate;
use App\Models\CandidateAnswer;
use App\Models\Category;
use App\Models\Lookup;
use App\Models\Question;
use App\Models\QuestionOption;
use App\Models\Test;
use App\Models\TestEvent;
use App\Models\TestProfile;
use App\Models\User;
use App\Services\TestGenerationService;
use App\Services\TestSubmissionService;
use Illuminate\Http\UploadedFile;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Reader\XLSX\Reader;
use OpenSpout\Writer\XLSX\Writer;

beforeEach(function () {
    $this->user = User::factory()->create();
    $this->headers = ['Authorization' => 'Bearer '.auth('api')->login($this->user)];

    // Departments and designations are managed lists.
    foreach (['Finance', 'Sales'] as $d) {
        Lookup::create(['type' => 'department', 'name' => $d]);
    }
    foreach (['Associate', 'Analyst', 'Clerk'] as $d) {
        Lookup::create(['type' => 'designation', 'name' => $d]);
    }

    $this->category = Category::factory()->create(['name' => 'IQ', 'is_active' => true]);
    $this->question = Question::factory()->create(['category_id' => $this->category->id, 'type' => 'mcq', 'marks' => 4, 'is_active' => true]);
    foreach (['A', 'B', 'C', 'D'] as $label) {
        QuestionOption::factory()->create(['question_id' => $this->question->id, 'label' => $label, 'is_correct' => $label === 'A']);
    }
    $this->correct = $this->question->options()->where('label', 'A')->value('id');
    $this->wrong = $this->question->options()->where('label', 'B')->value('id');

    /** A graded test for $person submitted at $when, answered correctly or not. */
    $this->gradedTest = function (?Candidate $person, string $when, bool $correct, string $name = 'Walk-in'): Test {
        $test = app(TestGenerationService::class)->generate(
            $person?->name ?? $name, $person?->cnic, [['category_id' => $this->category->id, 'count' => 1]], 30, null, $person?->id,
        );
        $test->update(['status' => 'in_progress', 'started_at' => now(), 'expires_at' => now()->addHour()]);
        CandidateAnswer::create(['test_id' => $test->id, 'question_id' => $this->question->id, 'selected_option_id' => $correct ? $this->correct : $this->wrong]);
        app(TestSubmissionService::class)->submit($test, 'manual');
        $test->update(['submitted_at' => $when]);

        return $test->fresh();
    };
});

// --- Optional CNIC ---------------------------------------------------------------------------------

it('creates a candidate and a test without a CNIC', function () {
    $id = $this->withHeaders($this->headers)
        ->postJson('/api/candidates', ['name' => 'New Hire'])
        ->assertCreated()
        ->assertJsonPath('data.cnic', null)
        ->assertJsonPath('data.employment_status', 'candidate')
        ->json('data.id');

    $this->withHeaders($this->headers)
        ->postJson('/api/tests/generate', [
            'candidate_name' => 'New Hire',
            'candidate_id' => $id,
            'categories' => [['category_id' => $this->category->id, 'count' => 1]],
            'duration_minutes' => 20,
        ])
        ->assertCreated()
        ->assertJsonPath('data.candidate_cnic', null);
});

it('allows many people without a CNIC or employee ID', function () {
    foreach (['One', 'Two'] as $name) {
        $this->withHeaders($this->headers)
            ->postJson('/api/candidates', ['name' => $name, 'cnic' => '', 'employee_id' => ''])
            ->assertCreated();
    }
    expect(Candidate::whereNull('cnic')->whereNull('employee_id')->count())->toBe(2);
});

// --- Hiring, confirmation and employee ID history --------------------------------------------------

it('hires, confirms and keeps the employee ID history', function () {
    $person = Candidate::factory()->create(['cnic' => null]);

    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$person->id}/hire", [
            'hired_on' => '2026-07-01', 'employee_id' => 'PRB-101', 'department' => 'Finance', 'designation' => 'Associate', 'cnic' => '35202-1111111-1',
        ])
        ->assertOk()
        ->assertJsonPath('data.employment_status', 'probation')
        ->assertJsonPath('data.employee_id', 'PRB-101');

    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$person->id}/confirm", ['confirmed_on' => '2026-10-01', 'employee_id' => 'EMP-5001'])
        ->assertOk()
        ->assertJsonPath('data.employment_status', 'confirmed')
        ->assertJsonPath('data.employee_id', 'EMP-5001');

    $history = $this->withHeaders($this->headers)->getJson("/api/candidates/{$person->id}")->json('data.employee_id_history');
    expect($history)->toHaveCount(2)
        ->and($history[0])->toMatchArray(['old_employee_id' => 'PRB-101', 'new_employee_id' => 'EMP-5001', 'reason' => 'Confirmed after probation', 'changed_by' => $this->user->name])
        ->and($history[1])->toMatchArray(['old_employee_id' => null, 'new_employee_id' => 'PRB-101', 'reason' => 'Hired']);

    // The old probation ID still finds the person.
    $this->withHeaders($this->headers)->getJson('/api/candidates?search=PRB-101')->assertJsonPath('data.0.id', $person->id);
});

it('logs an employee ID changed by editing or the dedicated action, and rejects duplicates', function () {
    $person = Candidate::factory()->create(['employee_id' => 'E-1']);
    Candidate::factory()->create(['employee_id' => 'E-TAKEN']);

    $this->withHeaders($this->headers)
        ->putJson("/api/candidates/{$person->id}", ['name' => $person->name, 'employee_id' => 'E-2'])
        ->assertOk();
    $this->withHeaders($this->headers)
        ->putJson("/api/candidates/{$person->id}/employee-id", ['employee_id' => 'E-3', 'reason' => 'Re-numbering'])
        ->assertOk();
    $this->withHeaders($this->headers)
        ->putJson("/api/candidates/{$person->id}/employee-id", ['employee_id' => 'E-TAKEN', 'reason' => 'Oops'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['employee_id']);

    expect($person->employeeIdChanges()->pluck('new_employee_id')->all())->toBe(['E-3', 'E-2']);
});

// --- Linking past tests --------------------------------------------------------------------------

it('suggests and links tests taken before the person had a record, and can unlink', function () {
    $person = Candidate::factory()->create(['name' => 'Ayesha Noor', 'cnic' => null]);
    $hiringTest = ($this->gradedTest)(null, '2026-06-01 10:00:00', true, 'Ayesha Noor');
    ($this->gradedTest)(null, '2026-06-02 10:00:00', true, 'Someone Else');

    $suggested = $this->withHeaders($this->headers)->getJson("/api/candidates/{$person->id}/linkable-tests")->json('data');
    expect(collect($suggested)->pluck('id')->all())->toBe([$hiringTest->id]);

    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$person->id}/tests/link", ['test_ids' => [$hiringTest->id]])
        ->assertOk()
        ->assertJsonPath('linked', 1);
    expect($hiringTest->fresh()->candidate_id)->toBe($person->id);

    $this->withHeaders($this->headers)->deleteJson("/api/candidates/{$person->id}/tests/{$hiringTest->id}")->assertOk();
    expect($hiringTest->fresh()->candidate_id)->toBeNull();
});

it('does not move a test that already belongs to someone else', function () {
    $owner = Candidate::factory()->create();
    $other = Candidate::factory()->create();
    $test = ($this->gradedTest)($owner, '2026-06-01 10:00:00', true);

    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$other->id}/tests/link", ['test_ids' => [$test->id]])
        ->assertJsonPath('linked', 0);
    expect($test->fresh()->candidate_id)->toBe($owner->id);
});

// --- Appraisal report ------------------------------------------------------------------------------

it('reports only employees with an employee ID, within the date range, excluding the Excel score', function () {
    $emp = Candidate::factory()->create(['employee_id' => 'EMP-1', 'department' => 'Finance', 'excel_score' => 20]);
    $noId = Candidate::factory()->create(['employee_id' => null]);
    ($this->gradedTest)($emp, '2026-03-10 09:00:00', true);   // 100%
    ($this->gradedTest)($emp, '2026-04-10 09:00:00', false);  // 0%
    ($this->gradedTest)($emp, '2025-12-31 09:00:00', true);   // outside range
    ($this->gradedTest)($noId, '2026-03-11 09:00:00', true);  // no employee ID: excluded
    ($this->gradedTest)(null, '2026-03-12 09:00:00', true);   // unlinked: excluded

    $report = $this->withHeaders($this->headers)
        ->getJson('/api/reports/performance?from=2026-01-01&to=2026-06-30')
        ->assertOk()
        ->json();

    expect($report['summary'])->toMatchArray(['people' => 1, 'tests' => 2])
        ->and($report['people'][0])->toMatchArray([
            'employee_id' => 'EMP-1', 'tests_count' => 2, 'average_percent' => 50, 'best_percent' => 100, 'latest_percent' => 0, 'excel_score' => 20,
        ])
        ->and($report['people'][0]['categories'])->toBe(['IQ' => 50]);

    $this->withHeaders($this->headers)
        ->getJson('/api/reports/performance?from=2026-01-01&to=2026-06-30&department=Sales')
        ->assertJsonPath('summary.people', 0);
});

it('exports the report with a Summary and a Test-wise scores sheet', function () {
    $emp = Candidate::factory()->create(['employee_id' => 'EMP-9', 'name' => 'Zara Ali']);
    ($this->gradedTest)($emp, '2026-05-01 09:00:00', true);

    $response = $this->withHeaders($this->headers)->get('/api/reports/performance/export?from=2026-01-01&to=2026-12-31');
    $response->assertOk();

    $path = tempnam(sys_get_temp_dir(), 'export_test_');
    file_put_contents($path, $response->streamedContent());
    $reader = new Reader;
    $reader->open($path);
    $sheets = [];
    foreach ($reader->getSheetIterator() as $sheet) {
        $sheets[$sheet->getName()] = collect(iterator_to_array($sheet->getRowIterator(), false))
            ->map(fn ($row) => array_map(fn ($c) => $c->getValue(), $row->cells))->all();
    }
    $reader->close();
    unlink($path);

    expect(array_keys($sheets))->toBe(['Summary', 'Test-wise scores'])
        ->and(collect($sheets['Summary'])->first(fn ($r) => ($r[0] ?? null) === 'EMP-9'))->toContain('Zara Ali')
        ->and(collect($sheets['Test-wise scores'])->first(fn ($r) => ($r[0] ?? null) === 'EMP-9'))->toContain(100);
});

// --- Bulk employee update ---------------------------------------------------------------------------

it('bulk-updates employee IDs and designations from the template, logging ID changes', function () {
    $a = Candidate::factory()->create(['employee_id' => 'PRB-1', 'designation' => null]);
    $b = Candidate::factory()->create(['employee_id' => null]);
    Candidate::factory()->create(['employee_id' => 'EMP-TAKEN']);

    $path = tempnam(sys_get_temp_dir(), 'bulk_people_test_');
    $writer = new Writer;
    $writer->openToFile($path);
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['Person #', 'Name', 'Employee ID', 'Designation'])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), [$a->id, $a->name, 'EMP-100', 'Analyst'])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), [$b->id, $b->name, 'EMP-TAKEN', 'Clerk'])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), [999999, 'Ghost', 'EMP-X', ''])));
    $writer->close();

    $preview = $this->withHeaders($this->headers)
        ->post('/api/candidates/bulk-update/preview', ['file' => new UploadedFile($path, 'people.xlsx', null, null, true)])
        ->assertOk()
        ->json();

    expect($preview)->toMatchArray(['matched' => 2, 'changed' => 1, 'errors' => 2])
        ->and($preview['rows'][0]['changes'])->toHaveKeys(['employee_id', 'designation'])
        ->and($preview['rows'][1]['errors'][0])->toContain('already belongs');

    $this->withHeaders($this->headers)
        ->postJson('/api/candidates/bulk-update/apply', ['rows' => $preview['rows']])
        ->assertOk()
        ->assertJson(['applied' => 1, 'skipped' => 2]);

    expect($a->fresh())->employee_id->toBe('EMP-100')->designation->toBe('Analyst')
        ->and($a->employeeIdChanges()->first())->old_employee_id->toBe('PRB-1')->reason->toBe('Bulk update')
        ->and($b->fresh()->employee_id)->toBeNull();
});

it('bulk-adds new people from rows without a Person #, matching list names case-insensitively', function () {
    $existing = Candidate::factory()->create(['employee_id' => 'EMP-1', 'cnic' => '35202-1111111-1', 'designation' => null]);

    $path = tempnam(sys_get_temp_dir(), 'bulk_people_test_');
    $writer = new Writer;
    $writer->openToFile($path);
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['Person #', 'Name', 'CNIC', 'Employee ID', 'Department', 'Designation', 'Email'])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['', 'Ali Khan', '35202-2222222-2', 'EMP-2', 'finance', 'Analyst', 'ali@example.com'])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['', 'Sara', '', '', '', '', ''])));
    // No Person #, but the employee ID matches someone → updates them instead of adding.
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['', 'Whoever', '35202-1111111-1', 'EMP-1', '', 'Clerk', ''])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['', 'No CNIC', '', 'EMP-3', '', '', ''])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['', 'Bad Dept', '', '', 'Marketing', '', ''])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['', 'Dup', '35202-2222222-2', '', '', '', ''])));
    $writer->close();

    $preview = $this->withHeaders($this->headers)
        ->post('/api/candidates/bulk-update/preview', ['file' => new UploadedFile($path, 'people.xlsx', null, null, true)])
        ->assertOk()
        ->json();

    expect($preview)->toMatchArray(['new' => 2, 'changed' => 1, 'errors' => 3])
        ->and($preview['rows'][0])->toMatchArray(['is_new' => true, 'name' => 'Ali Khan'])
        ->and($preview['rows'][0]['values']['department'])->toBe('Finance')
        ->and($preview['rows'][2]['person_id'])->toBe($existing->id)
        ->and($preview['rows'][3]['errors'][0])->toContain('CNIC is required')
        ->and($preview['rows'][4]['errors'][0])->toContain('not in the list')
        ->and($preview['rows'][5]['errors'][0])->toContain('more than one row');

    $this->withHeaders($this->headers)
        ->postJson('/api/candidates/bulk-update/apply', ['rows' => $preview['rows']])
        ->assertOk()
        ->assertJson(['applied' => 1, 'created' => 2]);

    $ali = Candidate::where('name', 'Ali Khan')->first();
    expect($ali)->employee_id->toBe('EMP-2')->department->toBe('Finance')->employment_status->toBe('probation')->email->toBe('ali@example.com')
        ->and($ali->employeeIdChanges()->first()->reason)->toBe('Bulk add')
        ->and(Candidate::where('name', 'Sara')->first()->employment_status)->toBe('candidate')
        ->and($existing->fresh()->designation)->toBe('Clerk')
        ->and(Candidate::where('name', 'Bad Dept')->exists())->toBeFalse();

    // Uploading the same file again: people with a CNIC/ID now match; a name-only row is flagged.
    $again = $this->withHeaders($this->headers)
        ->post('/api/candidates/bulk-update/preview', ['file' => new UploadedFile($path, 'people.xlsx', null, null, true)])
        ->json();
    expect($again['rows'][0])->toMatchArray(['is_new' => false, 'person_id' => $ali->id, 'changes' => []])
        ->and($again['rows'][1]['is_new'])->toBeTrue()
        ->and($again['rows'][1]['warnings'][0])->toContain('already exists');
});

it('adds missing departments and designations from the people file when asked', function () {
    $path = tempnam(sys_get_temp_dir(), 'bulk_people_test_');
    $writer = new Writer;
    $writer->openToFile($path);
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['Name', 'Department', 'Designation'])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['Omar', 'Marketing', 'Manager'])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['Hina', 'marketing', 'Analyst'])));
    $writer->close();

    $preview = $this->withHeaders($this->headers)
        ->post('/api/candidates/bulk-update/preview', ['file' => new UploadedFile($path, 'people.xlsx', null, null, true), 'add_missing_lists' => '1'])
        ->assertOk()
        ->json();

    expect($preview)->toMatchArray(['new' => 2, 'errors' => 0])
        ->and($preview['new_lookups'])->toBe(['department' => ['Marketing'], 'designation' => ['Manager']])
        ->and($preview['rows'][1]['values']['department'])->toBe('Marketing');

    $this->withHeaders($this->headers)
        ->postJson('/api/candidates/bulk-update/apply', ['rows' => $preview['rows'], 'add_missing_lists' => true])
        ->assertOk()
        ->assertJson(['created' => 2]);

    expect(Lookup::where('type', 'department')->where('name', 'Marketing')->count())->toBe(1)
        ->and(Lookup::where('type', 'designation')->where('name', 'Manager')->exists())->toBeTrue()
        ->and(Candidate::where('department', 'Marketing')->count())->toBe(2);
});

it('downloads a blank template for adding people', function () {
    Candidate::factory()->create();

    $response = $this->withHeaders($this->headers)->get('/api/candidates/bulk-update/template?blank=1')->assertOk();
    $path = tempnam(sys_get_temp_dir(), 'tpl_').'.xlsx';
    file_put_contents($path, $response->streamedContent());
    $reader = new Reader;
    $reader->open($path);
    $rows = [];
    foreach ($reader->getSheetIterator() as $sheet) {
        foreach ($sheet->getRowIterator() as $row) {
            $rows[] = array_map(fn ($c) => $c->getValue(), $row->cells);
        }
    }
    $reader->close();
    unlink($path);

    expect($rows)->toHaveCount(1)->and($rows[0])->toContain('Name', 'Email', 'Phone');
});

it('bulk-adds departments and designations, skipping ones already listed', function () {
    $this->withHeaders($this->headers)
        ->postJson('/api/lookups/bulk', ['type' => 'department', 'names' => ['  HR ', 'finance', 'IT', 'hr', '']])
        ->assertCreated()
        ->assertJson(['created' => ['HR', 'IT'], 'skipped' => 1]);

    expect(Lookup::where('type', 'department')->pluck('name')->sort()->values()->all())->toBe(['Finance', 'HR', 'IT', 'Sales']);

    $this->withHeaders($this->headers)->postJson('/api/lookups/bulk', ['type' => 'grade', 'names' => ['A']])->assertUnprocessable();
});

// --- Bulk test generation ---------------------------------------------------------------------------

it('generates one test per selected person from a profile', function () {
    $profile = TestProfile::create(['name' => 'Appraisal IQ', 'duration_minutes' => 20]);
    $profile->categories()->create(['category_id' => $this->category->id, 'question_count' => 1]);
    $people = Candidate::factory()->count(3)->create();

    $response = $this->withHeaders($this->headers)
        ->postJson('/api/tests/generate-bulk', ['test_profile_id' => $profile->id, 'candidate_ids' => $people->pluck('id')->all()])
        ->assertCreated()
        ->assertJson(['created' => 3, 'failed' => 0]);

    expect(Test::whereIn('candidate_id', $people->pluck('id'))->count())->toBe(3)
        ->and(collect($response->json('results'))->pluck('test.test_id')->filter())->toHaveCount(3);
});

// --- Tab-switch / integrity logging ---------------------------------------------------------------

it('records tab switches during the test and shows them on the test', function () {
    $person = Candidate::factory()->create();
    $test = app(TestGenerationService::class)->generate($person->name, null, [['category_id' => $this->category->id, 'count' => 1]], 30, null, $person->id);
    $test->update(['status' => 'in_progress', 'started_at' => now()->subMinutes(5), 'expires_at' => now()->addMinutes(25)]);

    $this->postJson("/api/candidate/{$test->test_id}/events", ['events' => [
        ['type' => 'tab_hidden', 'occurred_at' => now()->subMinutes(3)->toISOString(), 'duration_seconds' => 40, 'question_number' => 1],
        ['type' => 'window_blur', 'occurred_at' => now()->subMinutes(2)->toISOString(), 'duration_seconds' => 5],
        ['type' => 'paste', 'occurred_at' => now()->subMinute()->toISOString()],
    ]])->assertOk()->assertJsonPath('recorded', 3);

    $this->postJson("/api/candidate/{$test->test_id}/events", ['events' => [['type' => 'hacking', 'occurred_at' => now()->toISOString()]]])
        ->assertUnprocessable();

    $integrity = $this->withHeaders($this->headers)->getJson("/api/results/{$test->id}")->json('integrity');
    expect($integrity)->toMatchArray(['tab_switches' => 1, 'window_switches' => 1, 'time_away_seconds' => 45, 'pastes' => 1])
        ->and($integrity['events'])->toHaveCount(3);

    $this->withHeaders($this->headers)->getJson('/api/tests')->assertJsonPath('data.0.left_test_count', 2);
});

it('ignores events once the test is over', function () {
    $person = Candidate::factory()->create();
    $test = ($this->gradedTest)($person, now()->toDateTimeString(), true);

    $this->postJson("/api/candidate/{$test->test_id}/events", ['events' => [['type' => 'tab_hidden', 'occurred_at' => now()->toISOString()]]])
        ->assertOk()
        ->assertJsonPath('recorded', 0);
    expect(TestEvent::count())->toBe(0);
});

// --- Auto-hire and leaving ------------------------------------------------------------------------

it('auto-marks a candidate as hired when an employee ID is saved', function () {
    $id = $this->withHeaders($this->headers)
        ->postJson('/api/candidates', ['name' => 'Direct Hire', 'employee_id' => 'EMP-77', 'cnic' => '35202-7777777-7'])
        ->assertCreated()
        ->assertJsonPath('data.employment_status', 'probation')
        ->assertJsonPath('data.hired_on', now()->toDateString())
        ->json('data.id');
    expect(Candidate::find($id)->employeeIdChanges()->count())->toBe(1);

    $other = Candidate::factory()->create();
    $this->withHeaders($this->headers)
        ->putJson("/api/candidates/{$other->id}/employee-id", ['employee_id' => 'EMP-78', 'reason' => 'Joined'])
        ->assertJsonPath('data.employment_status', 'probation');

    // Already-confirmed staff stay confirmed.
    $confirmed = Candidate::factory()->create(['employment_status' => 'confirmed']);
    $this->withHeaders($this->headers)
        ->putJson("/api/candidates/{$confirmed->id}/employee-id", ['employee_id' => 'EMP-79', 'reason' => 'Assigned'])
        ->assertJsonPath('data.employment_status', 'confirmed');
});

it('marks an employee as left, keeps their ID and history, and can rehire them', function () {
    $person = Candidate::factory()->create(['employee_id' => 'EMP-5', 'employment_status' => 'confirmed', 'confirmed_on' => '2026-01-01']);

    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$person->id}/leave", ['left_on' => '2026-11-30', 'leaving_reason' => 'resigned', 'leaving_remarks' => 'Moved abroad'])
        ->assertOk()
        ->assertJsonPath('data.employment_status', 'left')
        ->assertJsonPath('data.employee_id', 'EMP-5')
        ->assertJsonPath('data.leaving_reason', 'resigned');

    $this->withHeaders($this->headers)->getJson('/api/candidates?employment_status=left')->assertJsonPath('data.0.id', $person->id);
    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$person->id}/leave", ['left_on' => '2026-11-30', 'leaving_reason' => 'bored'])
        ->assertUnprocessable();

    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$person->id}/hire", ['hired_on' => '2027-02-01', 'employee_id' => 'EMP-5'])
        ->assertOk()
        ->assertJsonPath('data.employment_status', 'probation')
        ->assertJsonPath('data.left_on', null)
        ->assertJsonPath('data.confirmed_on', null);
});
