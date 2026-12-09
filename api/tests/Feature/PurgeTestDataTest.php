<?php

use App\Models\AuditLog;
use App\Models\Candidate;
use App\Models\CandidateAnswer;
use App\Models\Category;
use App\Models\EmployeeIdChange;
use App\Models\Lookup;
use App\Models\Question;
use App\Models\QuestionOption;
use App\Models\Result;
use App\Models\Test;
use App\Models\TestEvent;
use App\Models\TestProfile;
use App\Models\TestProfileCategory;
use App\Models\User;
use App\Services\TestGenerationService;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    Storage::fake('public');
    Storage::fake('uploads');

    $this->user = User::factory()->create();
    $category = Category::factory()->create(['is_active' => true]);
    $this->question = Question::factory()->create(['category_id' => $category->id, 'type' => 'mcq', 'marks' => 1, 'is_active' => true]);
    QuestionOption::factory()->create(['question_id' => $this->question->id, 'label' => 'A', 'is_correct' => true]);
    $this->profile = TestProfile::create(['name' => 'Appraisal', 'duration_minutes' => 10]);
    $this->profile->categories()->create(['category_id' => $category->id, 'question_count' => 1]);

    Lookup::create(['type' => 'department', 'name' => 'Finance']);
    Lookup::create(['type' => 'department', 'name' => 'Old Dept']);
    $this->person = Candidate::factory()->create(['employee_id' => 'E-1', 'cnic' => '35202-1234567-1', 'department' => 'Finance', 'cv_path' => 'cvs/e1.pdf']);
    $this->person->employeeIdChanges()->create(['old_employee_id' => null, 'new_employee_id' => 'E-1', 'reason' => 'Hired']);
    Storage::disk('uploads')->put('cvs/e1.pdf', 'x');

    $test = app(TestGenerationService::class)->generateFromProfile($this->profile->load('categories'), $this->person->name, null, $this->person->id);
    CandidateAnswer::create(['test_id' => $test->id, 'question_id' => $this->question->id, 'answer_image_path' => 'answers/a.png']);
    Storage::disk('public')->put('answers/a.png', 'x');
    Result::create(['test_id' => $test->id, 'mcq_marks' => 1, 'descriptive_marks' => 0, 'total_obtained' => 1, 'is_finalized' => true]);
    TestEvent::insert(['test_id' => $test->id, 'type' => 'tab_hidden', 'occurred_at' => now(), 'created_at' => now()]);
});

it('deletes tests, people, profiles and lists, and keeps the question bank, users and audit log', function () {
    $this->artisan('app:purge-data')
        ->expectsQuestion('Type DELETE to continue', 'DELETE')
        ->assertSuccessful();

    expect(Test::count())->toBe(0)
        ->and(CandidateAnswer::count())->toBe(0)
        ->and(Result::count())->toBe(0)
        ->and(TestEvent::count())->toBe(0)
        ->and(Storage::disk('public')->exists('answers/a.png'))->toBeFalse()
        ->and(Question::count())->toBe(1)
        ->and(QuestionOption::count())->toBe(1)
        ->and(User::count())->toBe(1)
        ->and(Candidate::count())->toBe(0)
        ->and(EmployeeIdChange::count())->toBe(0)
        ->and(Storage::disk('uploads')->exists('cvs/e1.pdf'))->toBeFalse()
        ->and(TestProfile::count())->toBe(0)
        ->and(TestProfileCategory::count())->toBe(0)
        ->and(Lookup::count())->toBe(0)
        ->and(Category::count())->toBe(1)
        ->and(AuditLog::where('action', 'purged')->exists())->toBeTrue();
});

it('deletes nothing unless confirmed', function () {
    $this->artisan('app:purge-data')
        ->expectsQuestion('Type DELETE to continue', 'no')
        ->assertFailed();

    expect(Test::count())->toBe(1)->and(Candidate::count())->toBe(1)->and(TestProfile::count())->toBe(1)->and(Lookup::count())->toBe(2);
});
