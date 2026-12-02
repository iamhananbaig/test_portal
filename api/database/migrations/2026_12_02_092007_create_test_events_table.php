<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Integrity log: what the candidate's browser reported during the test (tab switches, paste…). */
    public function up(): void
    {
        Schema::create('test_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('test_id')->constrained()->cascadeOnDelete();
            $table->string('type', 30);
            $table->unsignedInteger('question_number')->nullable();
            $table->unsignedInteger('duration_seconds')->nullable();
            $table->timestamp('occurred_at');
            $table->timestamp('created_at')->useCurrent();

            $table->index(['test_id', 'type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('test_events');
    }
};
