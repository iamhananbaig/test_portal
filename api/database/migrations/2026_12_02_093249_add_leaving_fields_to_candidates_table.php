<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Employees who leave (resign, terminated…) keep their record and test history, marked as left. */
    public function up(): void
    {
        Schema::table('candidates', function (Blueprint $table) {
            $table->date('left_on')->nullable()->after('confirmed_on');
            $table->string('leaving_reason', 30)->nullable()->after('left_on');
            $table->string('leaving_remarks', 500)->nullable()->after('leaving_reason');
        });
    }

    public function down(): void
    {
        Schema::table('candidates', function (Blueprint $table) {
            $table->dropColumn(['left_on', 'leaving_reason', 'leaving_remarks']);
        });
    }
};
