<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Scheduled tests: a test can open at a set time (available_from) and must be started before
     * expires_at, so a batch issued today can be taken in a window later. The title (the profile's
     * name) tells an employee with several tests which one is which.
     */
    public function up(): void
    {
        Schema::table('tests', function (Blueprint $table) {
            $table->string('title')->nullable()->after('test_id');
            $table->timestamp('available_from')->nullable()->after('started_at');
        });
    }

    public function down(): void
    {
        Schema::table('tests', function (Blueprint $table) {
            $table->dropColumn(['title', 'available_from']);
        });
    }
};
