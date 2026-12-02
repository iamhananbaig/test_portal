<?php

use App\Models\Candidate;
use App\Models\CandidateAnswer;
use App\Models\Category;
use App\Models\Question;
use App\Models\QuestionOption;
use App\Models\Test;
use App\Models\User;
use App\Services\TestGenerationService;
use App\Services\TestSubmissionService;
use Carbon\CarbonInterface;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer;
use Tymon\JWTAuth\Facades\JWTAuth;

beforeEach(function () {
    $this->user = User::factory()->create();
    $this->headers = ['Authorization' => 'Bearer '.auth('api')->login($this->user)];

    $this->category = Category::factory()->create(['name' => 'IQ', 'is_active' => true]);
    $this->question = Question::factory()->create([
        'category_id' => $this->category->id,
        'type' => 'mcq',
        'marks' => 2,
        'is_active' => true,
    ]);
    foreach (['A', 'B', 'C', 'D'] as $label) {
        QuestionOption::factory()->create([
            'question_id' => $this->question->id,
            'label' => $label,
            'is_correct' => $label === 'B',
        ]);
    }

    $this->makeTest = function (string $status = 'in_progress', ?CarbonInterface $expiresAt = null): Test {
        $test = app(TestGenerationService::class)->generate(
            'Jane Doe',
            '12345-1234567-1',
            [['category_id' => $this->category->id, 'count' => 1]],
            30,
        );

        if ($status !== 'ready') {
            $test->update([
                'status' => $status,
                'started_at' => now(),
                'expires_at' => $expiresAt ?? now()->addMinutes(30),
            ]);
        }

        return $test->fresh();
    };

    $this->optionId = fn (string $label): int => $this->question->options()->where('label', $label)->value('id');

    $this->editPayload = fn (string $correct = 'B') => [
        'category_id' => $this->category->id,
        'type' => 'mcq',
        'text' => 'Edited question text',
        'marks' => 2,
        'options' => collect(['A', 'B', 'C', 'D'])->map(fn ($l) => [
            'label' => $l,
            'text' => "Edited {$l}",
            'is_correct' => $l === $correct,
        ])->all(),
    ];
});

// --- Question edits must not break issued tests -------------------------------------------------

it('keeps option ids stable when an mcq question is edited', function () {
    $before = $this->question->options()->orderBy('label')->pluck('id', 'label');

    $this->withHeaders($this->headers)
        ->putJson("/api/questions/{$this->question->id}", ($this->editPayload)('C'))
        ->assertOk();

    $after = $this->question->options()->orderBy('label')->get()->keyBy('label');
    expect($after->map->id->all())->toBe($before->all())
        ->and($after['C']->is_correct)->toBeTrue()
        ->and($after['B']->is_correct)->toBeFalse()
        ->and($after['A']->text)->toBe('Edited A');
});

it('preserves completed answers and grading after the question is edited', function () {
    $test = ($this->makeTest)();
    $this->putJson("/api/candidate/{$test->test_id}/answer", [
        'question_id' => $this->question->id,
        'selected_option_id' => ($this->optionId)('B'),
    ])->assertOk();
    $this->postJson("/api/candidate/{$test->test_id}/submit")->assertOk();

    $this->withHeaders($this->headers)
        ->putJson("/api/questions/{$this->question->id}", ($this->editPayload)('C'))
        ->assertOk();

    $answer = CandidateAnswer::where('test_id', $test->id)->first();
    expect($answer->selected_option_id)->toBe(($this->optionId)('B'))
        ->and((float) $test->result->fresh()->mcq_marks)->toBe(2.0);
});

it('rejects an option id that is not in the test snapshot', function () {
    $test = ($this->makeTest)();
    $other = QuestionOption::factory()->create();

    $this->putJson("/api/candidate/{$test->test_id}/answer", [
        'question_id' => $this->question->id,
        'selected_option_id' => $other->id,
    ])->assertUnprocessable();
});

// --- Deadline handling ---------------------------------------------------------------------------

it('accepts answer saves within the grace period after the deadline', function () {
    $test = ($this->makeTest)('in_progress', now()->subSeconds(5));

    $this->putJson("/api/candidate/{$test->test_id}/answer", [
        'question_id' => $this->question->id,
        'selected_option_id' => ($this->optionId)('B'),
    ])->assertOk();

    $this->postJson("/api/candidate/{$test->test_id}/submit")->assertOk();

    $test->refresh();
    expect($test->status)->toBe('completed')
        ->and($test->submission_method)->toBe('auto')
        ->and((float) $test->result->mcq_marks)->toBe(2.0);
});

it('auto-submits instead of saving once the grace period has passed', function () {
    $test = ($this->makeTest)('in_progress', now()->subSeconds(TestSubmissionService::GRACE_SECONDS + 5));

    $this->putJson("/api/candidate/{$test->test_id}/answer", [
        'question_id' => $this->question->id,
        'selected_option_id' => ($this->optionId)('B'),
    ])->assertStatus(408);

    expect($test->fresh()->status)->toBe('completed');
});

it('auto-submits abandoned in-progress tests from the scheduler', function () {
    $abandoned = ($this->makeTest)('in_progress', now()->subMinutes(5));
    CandidateAnswer::create([
        'test_id' => $abandoned->id,
        'question_id' => $this->question->id,
        'selected_option_id' => ($this->optionId)('B'),
    ]);
    $active = ($this->makeTest)('in_progress', now()->addMinutes(10));

    $this->artisan('app:mark-expired-tests')->assertSuccessful();

    $abandoned->refresh();
    expect($abandoned->status)->toBe('completed')
        ->and($abandoned->submission_method)->toBe('auto')
        ->and((float) $abandoned->result->mcq_marks)->toBe(2.0)
        ->and($active->fresh()->status)->toBe('in_progress');
});

it('treats a test pending review as already completed on validate', function () {
    $test = ($this->makeTest)();
    $test->update(['status' => 'pending_review']);

    $this->postJson('/api/candidate/validate', ['test_id' => $test->test_id])
        ->assertStatus(409)
        ->assertJsonFragment(['status' => 'completed']);
});

// --- Answer images -------------------------------------------------------------------------------

it('replaces and removes a candidate answer image, deleting old files', function () {
    Storage::fake('public');
    $test = ($this->makeTest)();
    $url = "/api/candidate/{$test->test_id}/answer";

    $first = $this->post($url, [
        '_method' => 'PUT',
        'question_id' => $this->question->id,
        'answer_image' => UploadedFile::fake()->image('a.png'),
    ], ['Accept' => 'application/json'])->assertOk()->json('answer_image_path');
    Storage::disk('public')->assertExists($first);

    // A plain text save leaves the image untouched.
    $this->putJson($url, ['question_id' => $this->question->id, 'descriptive_answer' => 'x'])
        ->assertOk()
        ->assertJsonPath('answer_image_path', $first);

    $second = $this->post($url, [
        '_method' => 'PUT',
        'question_id' => $this->question->id,
        'answer_image' => UploadedFile::fake()->image('b.png'),
    ], ['Accept' => 'application/json'])->assertOk()->json('answer_image_path');
    Storage::disk('public')->assertMissing($first);
    Storage::disk('public')->assertExists($second);

    $this->putJson($url, ['question_id' => $this->question->id, 'remove_answer_image' => true])
        ->assertOk()
        ->assertJsonPath('answer_image_path', null);
    Storage::disk('public')->assertMissing($second);
    expect(CandidateAnswer::where('test_id', $test->id)->value('answer_image_path'))->toBeNull();
});

it('deletes a replaced question image only when no issued test references it', function () {
    Storage::fake('public');
    $url = "/api/questions/{$this->question->id}/image";

    $unused = $this->withHeaders($this->headers)
        ->post($url, ['image' => UploadedFile::fake()->image('q1.png')])->json('image_path');
    $used = $this->withHeaders($this->headers)
        ->post($url, ['image' => UploadedFile::fake()->image('q2.png')])->json('image_path');
    Storage::disk('public')->assertMissing($unused);

    ($this->makeTest)('ready'); // snapshots $used

    $this->withHeaders($this->headers)
        ->post($url, ['image' => UploadedFile::fake()->image('q3.png')])->assertOk();
    Storage::disk('public')->assertExists($used);
});

// --- Bulk upload ---------------------------------------------------------------------------------

it('accepts numeric and zero option cells in bulk upload and imports them', function () {
    $path = tempnam(sys_get_temp_dir(), 'bulk_regress_');
    $writer = new Writer;
    $writer->openToFile($path);
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['Category', 'Question', 'A', 'B', 'C', 'D', 'Correct', 'Marks'])));
    $writer->addRow(new Row(array_map(fn ($v) => Cell::fromValue($v), ['IQ', 'What is 2-2?', 0, 1, 2, 4, 'a', 1])));
    $writer->close();

    $file = new UploadedFile($path, 'q.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', null, true);
    $preview = $this->withHeaders($this->headers)
        ->post('/api/questions/validate-upload', ['file' => $file])
        ->assertOk()
        ->assertJsonPath('valid_count', 1)
        ->json('rows');

    expect($preview[0]['option_a'])->toBe('0')->and($preview[0]['correct_answer'])->toBe('A');

    $this->withHeaders($this->headers)
        ->postJson('/api/questions/bulk-import', ['rows' => $preview])
        ->assertOk()
        ->assertJsonPath('imported', 1);
});

// --- Auth / misc -------------------------------------------------------------------------------

it('refreshes an expired admin token', function () {
    $token = auth('api')->login($this->user);
    $this->travel(2)->hours();
    $this->app['auth']->forgetGuards(); // drop the user cached by login() so the token is re-checked

    $this->withHeader('Authorization', "Bearer {$token}")->getJson('/api/auth/me')->assertUnauthorized();

    $newToken = $this->withHeader('Authorization', "Bearer {$token}")
        ->postJson('/api/auth/refresh')
        ->assertOk()
        ->json('token');
    // The in-process JWT singleton keeps parser state between test requests, so verify the new
    // token directly rather than with a second HTTP call (verified end-to-end against a live server).
    expect($newToken)->not->toBe($token)
        ->and(JWTAuth::setToken($newToken)->authenticate()->id)->toBe($this->user->id);
});

it('rejects refresh with an invalid token', function () {
    $this->withHeader('Authorization', 'Bearer not-a-token')
        ->postJson('/api/auth/refresh')
        ->assertUnauthorized();
});

it('returns an excel score of zero as 0, not null', function () {
    $candidate = Candidate::factory()->create();

    $this->withHeaders($this->headers)
        ->putJson("/api/candidates/{$candidate->id}/excel-score", ['excel_score' => 0])
        ->assertOk()
        ->assertJsonPath('data.excel_score', 0);

    $this->withHeaders($this->headers)
        ->getJson("/api/candidates/{$candidate->id}")
        ->assertJsonPath('data.excel_score', 0);
});

it('rate limits candidates per test rather than per shared ip', function () {
    $a = ($this->makeTest)();
    $b = ($this->makeTest)();

    for ($i = 0; $i < 40; $i++) {
        $this->getJson("/api/candidate/{$a->test_id}/time")->assertOk();
    }

    // Same IP, different test: unaffected by the other candidate's traffic.
    $this->getJson("/api/candidate/{$b->test_id}/time")->assertOk();
});

it('generates test ids without ambiguous characters', function () {
    for ($i = 0; $i < 20; $i++) {
        expect(($this->makeTest)('ready')->test_id)->toMatch('/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/');
    }
});

// --- Live progress ---------------------------------------------------------------------------------

it('shows live progress for a test the candidate is still taking', function () {
    $test = ($this->makeTest)('in_progress', now()->addMinutes(10));
    $this->putJson("/api/candidate/{$test->test_id}/answer", [
        'question_id' => $this->question->id,
        'selected_option_id' => ($this->optionId)('B'),
    ])->assertOk();
    $this->putJson("/api/candidate/{$test->test_id}/flag", ['question_id' => $this->question->id])->assertOk();

    $response = $this->withHeaders($this->headers)->getJson("/api/results/{$test->id}")->assertOk();

    expect($response->json('test.status'))->toBe('in_progress')
        ->and($response->json('test.remaining_seconds'))->toBeGreaterThan(500)
        ->and($response->json('result'))->toBeNull()
        ->and($response->json('progress'))->toMatchArray(['total' => 1, 'answered' => 1, 'flagged' => 1, 'provisional_correct' => 1])
        ->and((float) $response->json('progress.provisional_mcq_marks'))->toBe(2.0)
        ->and($response->json('questions.0.is_flagged'))->toBeTrue();
});
