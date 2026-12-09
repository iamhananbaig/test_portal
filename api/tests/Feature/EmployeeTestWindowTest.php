<?php

use App\Models\Candidate;
use App\Models\Category;
use App\Models\Question;
use App\Models\QuestionOption;
use App\Models\Test;
use App\Models\TestProfile;
use App\Models\User;
use App\Services\TestGenerationService;

beforeEach(function () {
    $this->user = User::factory()->create();
    $this->headers = ['Authorization' => 'Bearer '.auth('api')->login($this->user)];

    $category = Category::factory()->create(['name' => 'IQ', 'is_active' => true]);
    $question = Question::factory()->create(['category_id' => $category->id, 'type' => 'mcq', 'marks' => 1, 'is_active' => true]);
    foreach (['A', 'B'] as $label) {
        QuestionOption::factory()->create(['question_id' => $question->id, 'label' => $label, 'is_correct' => $label === 'A']);
    }

    $this->profile = TestProfile::create(['name' => 'Annual Appraisal', 'duration_minutes' => 20, 'start_window_hours' => 24]);
    $this->profile->categories()->create(['category_id' => $category->id, 'question_count' => 1]);

    $this->employee = Candidate::factory()->create(['name' => 'Ayesha Khan', 'employee_id' => 'EMP-501', 'cnic' => '35202-1234567-1']);

    $this->issue = fn (?Carbon\Carbon $opens = null, ?Carbon\Carbon $startBy = null): Test => app(TestGenerationService::class)
        ->generateFromProfile($this->profile->load('categories'), $this->employee->name, null, $this->employee->id, $startBy, $opens);
});

it('issues bulk tests with a start window and the profile name as title', function () {
    $opens = now()->addDays(2)->startOfHour();
    $closes = $opens->copy()->addHours(4);

    $this->withHeaders($this->headers)->postJson('/api/tests/generate-bulk', [
        'test_profile_id' => $this->profile->id,
        'candidate_ids' => [$this->employee->id],
        'available_from' => $opens->toISOString(),
        'start_by' => $closes->toISOString(),
    ])->assertCreated()->assertJson(['created' => 1]);

    $test = Test::where('candidate_id', $this->employee->id)->sole();
    expect($test->title)->toBe('Annual Appraisal')
        ->and($test->available_from->equalTo($opens))->toBeTrue()
        ->and($test->expires_at->equalTo($closes))->toBeTrue();
});

it('defaults the deadline to the profile window after the test opens', function () {
    $opens = now()->addDay()->startOfHour();

    $test = ($this->issue)($opens);

    expect($test->expires_at->equalTo($opens->copy()->addHours(24)))->toBeTrue();
});

it('rejects a start-by time that is not after the opening time', function () {
    $opens = now()->addDays(2);

    $this->withHeaders($this->headers)->postJson('/api/tests/generate-bulk', [
        'test_profile_id' => $this->profile->id,
        'candidate_ids' => [$this->employee->id],
        'available_from' => $opens->toISOString(),
        'start_by' => $opens->copy()->subHour()->toISOString(),
    ])->assertUnprocessable()->assertJsonValidationErrors('start_by');

    expect(Test::count())->toBe(0);
});

it('lists an employee\'s open and upcoming tests by employee ID', function () {
    $open = ($this->issue)();
    $upcoming = ($this->issue)(now()->addDay());
    ($this->issue)()->update(['status' => 'completed']);
    ($this->issue)()->update(['expires_at' => now()->subMinute()]);

    $response = $this->postJson('/api/candidate/employee-tests', ['employee_id' => ' EMP-501 ', 'cnic' => '35202-1234567-1'])
        ->assertOk()
        ->assertJsonPath('name', 'Ayesha Khan')
        ->assertJsonCount(2, 'tests');

    $tests = collect($response->json('tests'))->keyBy('test_id');
    expect($tests[$open->test_id])->toMatchArray(['is_open' => true, 'title' => 'Annual Appraisal', 'question_count' => 1])
        ->and($tests[$upcoming->test_id]['is_open'])->toBeFalse();
});

it('needs a matching CNIC, and answers the same for unknown IDs, wrong CNICs and no tests', function () {
    $unknown = $this->postJson('/api/candidate/employee-tests', ['employee_id' => 'NOPE-1', 'cnic' => '35202-1234567-1'])->assertNotFound()->json('message');
    $none = $this->postJson('/api/candidate/employee-tests', ['employee_id' => 'EMP-501', 'cnic' => '35202-1234567-1'])->assertNotFound()->json('message');

    ($this->issue)();
    $wrongCnic = $this->postJson('/api/candidate/employee-tests', ['employee_id' => 'EMP-501', 'cnic' => '35202-7654321-1'])->assertNotFound()->json('message');

    expect($unknown)->toBe($none)->toBe($wrongCnic);
});

it('does not list tests for employees who have left', function () {
    ($this->issue)();
    $this->employee->update(['employment_status' => Candidate::STATUS_LEFT, 'left_on' => now()->toDateString(), 'leaving_reason' => 'resigned']);

    $this->postJson('/api/candidate/employee-tests', ['employee_id' => 'EMP-501', 'cnic' => '35202-1234567-1'])->assertNotFound();
});

it('requires a CNIC on the employee sign-in', function () {
    $this->postJson('/api/candidate/employee-tests', ['employee_id' => 'EMP-501'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('cnic');
});

it('requires a CNIC for anyone given an employee ID', function () {
    $this->withHeaders($this->headers)
        ->postJson('/api/candidates', ['name' => 'No Cnic', 'employee_id' => 'EMP-900'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('cnic');

    $this->withHeaders($this->headers)
        ->postJson('/api/candidates', ['name' => 'Walk-in Candidate'])
        ->assertCreated();

    $candidate = Candidate::where('name', 'Walk-in Candidate')->sole();
    $this->withHeaders($this->headers)
        ->putJson("/api/candidates/{$candidate->id}/employee-id", ['employee_id' => 'EMP-901', 'reason' => 'Hired'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('employee_id');

    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$candidate->id}/hire", ['hired_on' => now()->toDateString(), 'employee_id' => 'EMP-901'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('cnic');

    $this->withHeaders($this->headers)
        ->postJson("/api/candidates/{$candidate->id}/hire", ['hired_on' => now()->toDateString(), 'employee_id' => 'EMP-901', 'cnic' => '35202-1111111-1'])
        ->assertOk();
});

it('will not start a test before it opens', function () {
    $test = ($this->issue)(now()->addHour());

    $this->postJson('/api/candidate/validate', ['test_id' => $test->test_id])
        ->assertStatus(423)
        ->assertJsonPath('status', 'not_open');
    $this->postJson("/api/candidate/{$test->test_id}/start")->assertStatus(423);
    expect($test->fresh()->status)->toBe('ready');

    $this->travel(61)->minutes();

    $this->postJson("/api/candidate/{$test->test_id}/start")->assertOk();
    expect($test->fresh()->status)->toBe('in_progress');
});

it('keeps an extended deadline after the opening time', function () {
    $test = ($this->issue)(now()->addDays(3));

    $this->withHeaders($this->headers)
        ->postJson("/api/tests/{$test->id}/extend", ['start_by' => now()->addDay()->toISOString()])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('start_by');
});
