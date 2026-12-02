<?php

use App\Mail\TestInvitation;
use App\Mail\TestReminder;
use App\Models\AuditLog;
use App\Models\Candidate;
use App\Models\CandidateAnswer;
use App\Models\Category;
use App\Models\Lookup;
use App\Models\Question;
use App\Models\QuestionOption;
use App\Models\Test;
use App\Models\TestProfile;
use App\Models\User;
use App\Services\TestGenerationService;
use App\Services\TestSubmissionService;
use Illuminate\Support\Facades\Mail;
use Tymon\JWTAuth\Facades\JWTAuth;

beforeEach(function () {
    $this->admin = User::factory()->create(['role' => 'admin']);
    // Tokens without logging the guard in, so each request authenticates from its own token.
    $this->as = function (string $role) {
        $user = $role === 'admin' ? $this->admin : User::factory()->create(['role' => $role]);

        return ['Authorization' => 'Bearer '.JWTAuth::fromUser($user)];
    };
    $this->fresh = function () {
        $this->app['auth']->forgetGuards();
        JWTAuth::unsetToken();
    };
    $this->headers = ($this->as)('admin');

    $this->category = Category::factory()->create(['name' => 'IQ', 'is_active' => true]);
    $this->question = Question::factory()->create(['category_id' => $this->category->id, 'type' => 'mcq', 'marks' => 2, 'is_active' => true]);
    foreach (['A', 'B', 'C', 'D'] as $label) {
        QuestionOption::factory()->create(['question_id' => $this->question->id, 'label' => $label, 'is_correct' => $label === 'A', 'text' => "Option {$label}"]);
    }
    $this->correctId = $this->question->options()->where('label', 'A')->value('id');

    $this->profile = TestProfile::create(['name' => 'Appraisal', 'duration_minutes' => 20, 'start_window_hours' => 72, 'pass_percent' => 60]);
    $this->profile->categories()->create(['category_id' => $this->category->id, 'question_count' => 1]);
});

// --- Roles ------------------------------------------------------------------------------------------

it('lets each role do only its own work', function (string $role, string $method, string $url, int $status) {
    $this->withHeaders(($this->as)($role))->json($method, $url, $method === 'POST' ? ['name' => 'Someone'] : [])->assertStatus($status);
})->with([
    'viewer reads tests' => ['viewer', 'GET', '/api/tests', 200],
    'viewer reads reports' => ['viewer', 'GET', '/api/reports/performance?from=2026-01-01&to=2026-12-31', 200],
    'viewer cannot add people' => ['viewer', 'POST', '/api/candidates', 403],
    'marker cannot issue tests' => ['marker', 'POST', '/api/tests/generate-bulk', 403],
    'marker reads the marking queue' => ['marker', 'GET', '/api/marking/pending', 200],
    'hr adds people' => ['hr', 'POST', '/api/candidates', 201],
    'hr cannot manage users' => ['hr', 'GET', '/api/users', 403],
    'hr cannot read the audit log' => ['hr', 'GET', '/api/audit-log', 403],
    'admin manages users' => ['admin', 'GET', '/api/users', 200],
]);

it('blocks deactivated users and keeps at least one active admin', function () {
    $other = User::factory()->create(['role' => 'hr', 'email' => 'hr@example.com', 'password' => 'secret123']);

    $this->withHeaders($this->headers)->putJson("/api/users/{$other->id}", ['is_active' => false])->assertOk();
    $this->postJson('/api/auth/login', ['email' => 'hr@example.com', 'password' => 'secret123'])->assertForbidden();

    $this->withHeaders($this->headers)->putJson("/api/users/{$this->admin->id}", ['role' => 'viewer'])->assertUnprocessable();
});

// --- Audit log -----------------------------------------------------------------------------------

it('records admin changes with before and after values, but not candidate activity', function () {
    $person = Candidate::factory()->create(['name' => 'Audit Person']);
    $this->withHeaders($this->headers)->putJson("/api/candidates/{$person->id}", ['name' => 'Audit Person', 'phone' => '0300-1112223'])->assertOk();

    $entry = AuditLog::where('subject_type', 'Person')->where('action', 'updated')->latest('id')->first();
    expect($entry)->user_id->toBe($this->admin->id)
        ->and($entry->changes['phone'][1])->toBe('0300-1112223');

    // A candidate answering their test is not an admin change.
    $test = app(TestGenerationService::class)->generateFromProfile($this->profile, 'Cand', null);
    $before = AuditLog::count();
    ($this->fresh)();
    $this->flushHeaders();
    $this->postJson("/api/candidate/{$test->test_id}/start")->assertOk();
    expect(AuditLog::count())->toBe($before);

    $this->withHeaders($this->headers)->getJson('/api/audit-log?subject_type=Person')->assertOk()->assertJsonPath('data.0.subject_label', 'Audit Person');
});

// --- Managed departments / designations ------------------------------------------------------------

it('requires departments from the managed list and carries renames through to people', function () {
    $dept = Lookup::create(['type' => 'department', 'name' => 'Fin']);
    $person = Candidate::factory()->create(['department' => 'Fin']);

    $this->withHeaders($this->headers)->postJson('/api/candidates', ['name' => 'Z', 'department' => 'Typo Dept'])
        ->assertUnprocessable()->assertJsonValidationErrors(['department']);

    $this->withHeaders($this->headers)->putJson("/api/lookups/{$dept->id}", ['name' => 'Finance'])->assertOk();
    expect($person->fresh()->department)->toBe('Finance');

    $this->withHeaders($this->headers)->putJson("/api/lookups/{$dept->id}", ['is_active' => false])->assertOk();
    $this->withHeaders($this->headers)->getJson('/api/candidates/meta')->assertJsonPath('departments', []);
    $this->withHeaders($this->headers)->getJson('/api/lookups?type=department')->assertJsonPath('data.0.people_count', 1);
});

// --- Start window and extending -------------------------------------------------------------------

it('uses the profile start window or an explicit start-by time, and can extend an expired test', function () {
    $person = Candidate::factory()->create();
    $id = $this->withHeaders($this->headers)
        ->postJson('/api/tests/generate', ['test_profile_id' => $this->profile->id, 'candidate_name' => $person->name, 'candidate_id' => $person->id])
        ->assertCreated()->json('data.id');
    expect(Test::find($id)->expires_at->diffInHours(now(), true))->toBeGreaterThan(71);

    $startBy = now()->addDays(5)->startOfMinute();
    $other = $this->withHeaders($this->headers)
        ->postJson('/api/tests/generate', ['test_profile_id' => $this->profile->id, 'candidate_name' => 'Walk-in', 'start_by' => $startBy->toIso8601String()])
        ->json('data.id');
    expect(Test::find($other)->expires_at->equalTo($startBy))->toBeTrue();

    Test::find($other)->update(['status' => 'expired', 'expires_at' => now()->subHour()]);
    $this->withHeaders($this->headers)->postJson("/api/tests/{$other}/extend", ['start_by' => now()->addDay()->toIso8601String()])
        ->assertOk()->assertJsonPath('data.status', 'ready');
});

// --- One unfinished test per person ---------------------------------------------------------------

it('warns before issuing a second unfinished test, and bulk skips those people unless forced', function () {
    $person = Candidate::factory()->create();
    $payload = ['test_profile_id' => $this->profile->id, 'candidate_name' => $person->name, 'candidate_id' => $person->id];

    $this->withHeaders($this->headers)->postJson('/api/tests/generate', $payload)->assertCreated();
    $this->withHeaders($this->headers)->postJson('/api/tests/generate', $payload)->assertStatus(409)->assertJsonStructure(['active_test' => ['test_id']]);
    $this->withHeaders($this->headers)->postJson('/api/tests/generate', $payload + ['force' => true])->assertCreated();

    $fresh = Candidate::factory()->create();
    $this->withHeaders($this->headers)
        ->postJson('/api/tests/generate-bulk', ['test_profile_id' => $this->profile->id, 'candidate_ids' => [$person->id, $fresh->id]])
        ->assertJson(['created' => 1, 'failed' => 1]);
});

// --- Fairer tests -----------------------------------------------------------------------------------

it('shuffles and relabels options per test but still grades by the correct option', function () {
    $labelsOfCorrect = collect(range(1, 12))->map(function () {
        $test = app(TestGenerationService::class)->generateFromProfile($this->profile, 'Shuffle', null);
        $snapshot = $test->test_questions->first()->options_snapshot;
        expect(collect($snapshot)->pluck('label')->all())->toBe(['A', 'B', 'C', 'D']);

        $test->update(['status' => 'in_progress', 'started_at' => now(), 'expires_at' => now()->addHour()]);
        CandidateAnswer::create(['test_id' => $test->id, 'question_id' => $this->question->id, 'selected_option_id' => $this->correctId]);
        app(TestSubmissionService::class)->submit($test, 'manual');
        expect((float) $test->fresh()->result->mcq_marks)->toBe(2.0);

        return collect($snapshot)->firstWhere('is_correct', true)['label'];
    });

    expect($labelsOfCorrect->unique()->count())->toBeGreaterThan(1);
});

it('reports per-question correct rates and pass/fail against the pass mark', function () {
    foreach ([true, true, false] as $correct) {
        $test = app(TestGenerationService::class)->generateFromProfile($this->profile, 'Stats', null);
        $test->update(['status' => 'in_progress', 'started_at' => now(), 'expires_at' => now()->addHour()]);
        $wrong = $this->question->options()->where('label', 'B')->value('id');
        CandidateAnswer::create(['test_id' => $test->id, 'question_id' => $this->question->id, 'selected_option_id' => $correct ? $this->correctId : $wrong]);
        app(TestSubmissionService::class)->submit($test, 'manual');
    }

    $this->withHeaders($this->headers)->getJson('/api/questions')
        ->assertJsonPath('data.0.attempts_count', 3)
        ->assertJsonPath('data.0.correct_count', 2);

    $results = collect($this->withHeaders($this->headers)->getJson('/api/results')->json('data'));
    expect($results->pluck('passed')->countBy()->all())->toBe([1 => 2, 0 => 1]);
});

// --- Sending Test IDs ---------------------------------------------------------------------------------

it('emails the Test ID and reminds once before the start window closes', function () {
    Mail::fake();
    $person = Candidate::factory()->create(['email' => 'cand@example.com']);
    $test = app(TestGenerationService::class)->generateFromProfile($this->profile, $person->name, null, $person->id);

    $this->withHeaders($this->headers)->postJson("/api/tests/{$test->id}/send-email")->assertOk();
    Mail::assertQueued(TestInvitation::class, fn ($m) => $m->hasTo('cand@example.com') && $m->test->is($test));

    $this->travelTo($test->expires_at->copy()->subHours(2));
    $this->artisan('app:send-test-reminders')->assertSuccessful();
    $this->artisan('app:send-test-reminders')->assertSuccessful();
    Mail::assertQueued(TestReminder::class, 1);
});

it('refuses to email when there is no address', function () {
    $test = app(TestGenerationService::class)->generateFromProfile($this->profile, 'No Email', null);
    $this->withHeaders($this->headers)->postJson("/api/tests/{$test->id}/send-email")->assertUnprocessable();
});

// --- Full-screen ------------------------------------------------------------------------------------

it('passes the full-screen requirement to the candidate and logs leaving full-screen', function () {
    $this->profile->update(['require_fullscreen' => true]);
    $test = app(TestGenerationService::class)->generateFromProfile($this->profile, 'FS', null);
    $this->postJson("/api/candidate/{$test->test_id}/start")->assertOk();

    $this->getJson("/api/candidate/{$test->test_id}/questions")->assertJsonPath('require_fullscreen', true);
    $this->postJson("/api/candidate/{$test->test_id}/events", ['events' => [['type' => 'fullscreen_exit', 'occurred_at' => now()->toISOString()]]])
        ->assertJsonPath('recorded', 1);
    $this->withHeaders($this->headers)->getJson("/api/results/{$test->id}")->assertJsonPath('integrity.fullscreen_exits', 1);
});
