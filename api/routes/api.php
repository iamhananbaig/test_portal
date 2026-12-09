<?php

use App\Http\Controllers\Api\AuditLogController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BulkCandidateController;
use App\Http\Controllers\Api\BulkQuestionController;
use App\Http\Controllers\Api\BulkTestController;
use App\Http\Controllers\Api\CandidateController;
use App\Http\Controllers\Api\CandidateManagementController;
use App\Http\Controllers\Api\CategoryController;
use App\Http\Controllers\Api\LookupController;
use App\Http\Controllers\Api\MarkingController;
use App\Http\Controllers\Api\QuestionController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\ResultController;
use App\Http\Controllers\Api\TestController;
use App\Http\Controllers\Api\TestProfileController;
use App\Http\Controllers\Api\UserController;
use Illuminate\Support\Facades\Route;

Route::get('/health', fn () => response()->json(['status' => 'ok']));

Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:login');
Route::post('/auth/refresh', [AuthController::class, 'refresh'])->middleware('throttle:refresh');

Route::middleware(['auth:api', 'role', 'throttle:admin'])->group(function () {
    Route::post('/auth/logout', [AuthController::class, 'logout']);
    Route::get('/auth/me', [AuthController::class, 'me']);

    // --- Read: every role ------------------------------------------------------------------------
    Route::get('/categories', [CategoryController::class, 'index']);
    Route::get('/questions', [QuestionController::class, 'index']);
    Route::get('/questions/{question}', [QuestionController::class, 'show'])->whereNumber('question');
    Route::get('/test-profiles', [TestProfileController::class, 'index']);
    Route::get('/test-profiles/{test_profile}', [TestProfileController::class, 'show']);
    Route::get('/tests', [TestController::class, 'index']);
    Route::get('/tests/{test}', [TestController::class, 'show'])->whereNumber('test');
    Route::get('candidates/meta', [CandidateManagementController::class, 'meta']);
    Route::get('/candidates', [CandidateManagementController::class, 'index']);
    Route::get('/candidates/{candidate}', [CandidateManagementController::class, 'show'])->whereNumber('candidate');
    Route::get('/lookups', [LookupController::class, 'index']);
    Route::get('/marking/pending', [MarkingController::class, 'pending']);
    Route::get('/marking/{test}', [MarkingController::class, 'show'])->whereNumber('test');
    Route::get('/dashboard/stats', [ResultController::class, 'dashboardStats']);
    Route::get('/results', [ResultController::class, 'index']);
    Route::get('/results/{test}', [ResultController::class, 'show']);
    Route::get('/reports/performance', [ReportController::class, 'performance']);
    Route::get('/reports/performance/export', [ReportController::class, 'performanceExport']);

    // --- Question bank, people and tests: admin + HR ----------------------------------------------
    Route::middleware('role:admin,hr')->group(function () {
        Route::post('/categories', [CategoryController::class, 'store']);
        Route::put('/categories/{category}', [CategoryController::class, 'update']);
        Route::put('/categories/{category}/status', [CategoryController::class, 'toggleStatus']);

        Route::get('/questions/sample-download', [BulkQuestionController::class, 'sampleDownload']);
        Route::post('/questions/validate-upload', [BulkQuestionController::class, 'validate']);
        Route::post('/questions/bulk-import', [BulkQuestionController::class, 'import']);
        Route::post('/questions', [QuestionController::class, 'store']);
        Route::put('/questions/{question}', [QuestionController::class, 'update']);
        Route::put('/questions/{question}/status', [QuestionController::class, 'toggleStatus']);
        Route::post('/questions/{question}/image', [QuestionController::class, 'uploadImage']);
        Route::delete('/questions/{question}/image', [QuestionController::class, 'destroyImage']);
        Route::post('/questions/{question}/options/{option}/image', [QuestionController::class, 'uploadOptionImage']);
        Route::delete('/questions/{question}/options/{option}/image', [QuestionController::class, 'destroyOptionImage']);

        Route::post('/test-profiles', [TestProfileController::class, 'store']);
        Route::put('/test-profiles/{test_profile}', [TestProfileController::class, 'update']);
        Route::delete('/test-profiles/{test_profile}', [TestProfileController::class, 'destroy']);

        Route::post('/tests/generate', [TestController::class, 'generate']);
        Route::post('/tests/generate-bulk', [TestController::class, 'generateBulk']);
        Route::post('/tests/bulk/resolve', [BulkTestController::class, 'resolve']);
        Route::post('/tests/{test}/start', [TestController::class, 'start']);
        Route::post('/tests/{test}/extend', [TestController::class, 'extend']);
        Route::post('/tests/{test}/send-email', [TestController::class, 'sendEmail']);

        Route::post('/lookups', [LookupController::class, 'store']);
        Route::post('/lookups/bulk', [LookupController::class, 'bulkStore']);
        Route::put('/lookups/{lookup}', [LookupController::class, 'update']);

        Route::get('candidates/bulk-update/template', [BulkCandidateController::class, 'template']);
        Route::post('candidates/bulk-update/preview', [BulkCandidateController::class, 'preview']);
        Route::post('candidates/bulk-update/apply', [BulkCandidateController::class, 'apply']);
        Route::post('/candidates', [CandidateManagementController::class, 'store']);
        Route::put('/candidates/{candidate}', [CandidateManagementController::class, 'update']);
        Route::delete('/candidates/{candidate}', [CandidateManagementController::class, 'destroy']);
        Route::post('candidates/{candidate}/hire', [CandidateManagementController::class, 'hire']);
        Route::post('candidates/{candidate}/confirm', [CandidateManagementController::class, 'confirm']);
        Route::post('candidates/{candidate}/leave', [CandidateManagementController::class, 'leave']);
        Route::put('candidates/{candidate}/employee-id', [CandidateManagementController::class, 'changeEmployeeId']);
        Route::get('candidates/{candidate}/linkable-tests', [CandidateManagementController::class, 'linkableTests']);
        Route::post('candidates/{candidate}/tests/link', [CandidateManagementController::class, 'linkTests']);
        Route::delete('candidates/{candidate}/tests/{test}', [CandidateManagementController::class, 'unlinkTest']);
        Route::post('candidates/{candidate}/cv', [CandidateManagementController::class, 'uploadCv']);
        Route::get('candidates/{candidate}/cv', [CandidateManagementController::class, 'downloadCv']);
        Route::put('candidates/{candidate}/excel-score', [CandidateManagementController::class, 'updateExcelScore']);
    });

    // --- Marking: admin + marker --------------------------------------------------------------------
    Route::middleware('role:admin,marker')->group(function () {
        Route::put('/marking/{test}', [MarkingController::class, 'saveMarks']);
        Route::post('/marking/{test}/finalize', [MarkingController::class, 'finalize']);
    });

    // --- Users and audit log: admin -----------------------------------------------------------------
    Route::middleware('role:admin')->group(function () {
        Route::get('/users', [UserController::class, 'index']);
        Route::post('/users', [UserController::class, 'store']);
        Route::put('/users/{user}', [UserController::class, 'update']);
        Route::get('/audit-log', [AuditLogController::class, 'index']);
    });
});

Route::prefix('candidate')->middleware('throttle:candidate')->group(function () {
    Route::post('/validate', [CandidateController::class, 'validateTest']);
    Route::post('/employee-tests', [CandidateController::class, 'employeeTests']);
    Route::get('/{test:test_id}/instructions', [CandidateController::class, 'instructions']);
    Route::post('/{test:test_id}/start', [CandidateController::class, 'start']);
    Route::get('/{test:test_id}/questions', [CandidateController::class, 'questions']);
    Route::put('/{test:test_id}/answer', [CandidateController::class, 'answer']);
    Route::put('/{test:test_id}/flag', [CandidateController::class, 'flag']);
    Route::post('/{test:test_id}/events', [CandidateController::class, 'events']);
    Route::post('/{test:test_id}/submit', [CandidateController::class, 'submit']);
    Route::get('/{test:test_id}/status', [CandidateController::class, 'status']);
    Route::get('/{test:test_id}/time', [CandidateController::class, 'timeRemaining']);
});
