<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Candidates become people who may later be hired: CNIC is optional during hiring tests, and an
     * employee ID / department / designation are added when (and if) they join. Employee IDs change
     * (probation ID → permanent ID), so every change is kept in employee_id_changes.
     */
    public function up(): void
    {
        Schema::table('candidates', function (Blueprint $table) {
            $table->string('cnic', 15)->nullable()->change();
            $table->string('employee_id', 50)->nullable()->unique()->after('cnic');
            $table->string('department')->nullable()->after('employee_id');
            $table->string('designation')->nullable()->after('department');
            $table->string('employment_status', 20)->default('candidate')->after('designation');
            $table->date('hired_on')->nullable()->after('employment_status');
            $table->date('confirmed_on')->nullable()->after('hired_on');

            $table->index('employment_status');
            $table->index('department');
        });

        Schema::table('tests', function (Blueprint $table) {
            $table->string('candidate_cnic', 15)->nullable()->change();
            $table->index('submitted_at');
        });

        Schema::create('employee_id_changes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('candidate_id')->constrained()->cascadeOnDelete();
            $table->string('old_employee_id', 50)->nullable();
            $table->string('new_employee_id', 50)->nullable();
            $table->string('reason')->nullable();
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('changed_at')->useCurrent();

            $table->index('old_employee_id');
            $table->index('new_employee_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employee_id_changes');

        Schema::table('tests', function (Blueprint $table) {
            $table->dropIndex(['submitted_at']);
            $table->string('candidate_cnic', 15)->nullable(false)->change();
        });

        Schema::table('candidates', function (Blueprint $table) {
            $table->dropIndex(['employment_status']);
            $table->dropIndex(['department']);
            $table->dropUnique(['employee_id']);
            $table->dropColumn(['employee_id', 'department', 'designation', 'employment_status', 'hired_on', 'confirmed_on']);
            $table->string('cnic', 15)->nullable(false)->change();
        });
    }
};
