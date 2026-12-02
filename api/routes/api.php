<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BulkCandidateController;
use App\Http\Controllers\Api\BulkQuestionController;
use App\Http\Controllers\Api\CandidateController;
use App\Http\Controllers\Api\CandidateManagementController;
use App\Http\Controllers\Api\CategoryController;
use App\Http\Controllers\Api\MarkingController;
use App\Http\Controllers\Api\QuestionController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\ResultController;
use App\Http\Controllers\Api\TestController;
use App\Http\Controllers\Api\TestProfileController;
use Illuminate\Support\Facades\Route;

Route::get('/health', fn () => response()->json(['status' => 'ok']));

Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:login');
Route::post('/auth/refresh', [AuthController::class, 'refresh'])->middleware('throttle:refresh');

Route::middleware(['auth:api', 'throttle:admin'])->group(function () {
    Route::post('/auth/logout', [AuthController::class, 'logout']);
    Route::get('/auth/me', [AuthController::class, 'me']);

    Route::apiResource('categories', CategoryController::class)->only(['index', 'store', 'update']);
    Route::put('/categories/{category}/status', [CategoryController::class, 'toggleStatus']);

    Route::get('/questions/sample-download', [BulkQuestionController::class, 'sampleDownload']);
    Route::post('/questions/validate-upload', [BulkQuestionController::class, 'validate']);
    Route::post('/questions/bulk-import', [BulkQuestionController::class, 'import']);

    Route::apiResource('questions', QuestionController::class)->only(['index', 'show', 'store', 'update']);
    Route::put('/questions/{question}/status', [QuestionController::class, 'toggleStatus']);
    Route::post('/questions/{question}/image', [QuestionController::class, 'uploadImage']);
    Route::delete('/questions/{question}/image', [QuestionController::class, 'destroyImage']);
    Route::post('/questions/{question}/options/{option}/image', [QuestionController::class, 'uploadOptionImage']);
    Route::delete('/questions/{question}/options/{option}/image', [QuestionController::class, 'destroyOptionImage']);

    Route::apiResource('test-profiles', TestProfileController::class);

    Route::post('/tests/generate', [TestController::class, 'generate']);
    Route::post('/tests/generate-bulk', [TestController::class, 'generateBulk']);
    Route::get('/tests', [TestController::class, 'index']);
    Route::get('/tests/{test}', [TestController::class, 'show']);
    Route::post('/tests/{test}/start', [TestController::class, 'start']);

    Route::get('candidates/meta', [CandidateManagementController::class, 'meta']);
    Route::get('candidates/bulk-update/template', [BulkCandidateController::class, 'template']);
    Route::post('candidates/bulk-update/preview', [BulkCandidateController::class, 'preview']);
    Route::post('candidates/bulk-update/apply', [BulkCandidateController::class, 'apply']);
    Route::apiResource('candidates', CandidateManagementController::class);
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

    Route::get('/marking/pending', [MarkingController::class, 'pending']);
    Route::get('/marking/{test}', [MarkingController::class, 'show']);
    Route::put('/marking/{test}', [MarkingController::class, 'saveMarks']);
    Route::post('/marking/{test}/finalize', [MarkingController::class, 'finalize']);

    Route::get('/dashboard/stats', [ResultController::class, 'dashboardStats']);
    Route::get('/results', [ResultController::class, 'index']);
    Route::get('/results/{test}', [ResultController::class, 'show']);

    Route::get('/reports/performance', [ReportController::class, 'performance']);
    Route::get('/reports/performance/export', [ReportController::class, 'performanceExport']);
});

Route::prefix('candidate')->middleware('throttle:candidate')->group(function () {
    Route::post('/validate', [CandidateController::class, 'validateTest']);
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
