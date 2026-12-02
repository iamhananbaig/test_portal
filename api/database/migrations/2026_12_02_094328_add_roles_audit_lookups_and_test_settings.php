<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Roles: existing accounts stay admins.
        Schema::table('users', function (Blueprint $table) {
            $table->string('role', 20)->default('admin')->after('email');
            $table->boolean('is_active')->default(true)->after('role');
        });

        // Append-only audit trail of admin-side changes (same shape as the other finance apps).
        Schema::create('audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('user_name')->nullable();
            $table->string('action', 40);
            $table->string('subject_type', 40);
            $table->unsignedBigInteger('subject_id')->nullable();
            $table->string('subject_label')->nullable();
            $table->string('summary', 500);
            $table->json('changes')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->timestamp('created_at')->useCurrent()->index();
            $table->index(['subject_type', 'subject_id']);
        });

        // Managed department / designation lists (people keep the name; renames carry through).
        Schema::create('lookups', function (Blueprint $table) {
            $table->id();
            $table->string('type', 20);
            $table->string('name');
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->unique(['type', 'name']);
        });

        $now = now();
        foreach (['department', 'designation'] as $type) {
            $names = DB::table('candidates')->whereNotNull($type)->where($type, '!=', '')->distinct()->pluck($type);
            DB::table('lookups')->insert($names->map(fn ($n) => [
                'type' => $type, 'name' => $n, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now,
            ])->all());
        }

        Schema::table('test_profiles', function (Blueprint $table) {
            $table->unsignedSmallInteger('start_window_hours')->default(24)->after('duration_minutes');
            $table->decimal('pass_percent', 5, 2)->nullable()->after('start_window_hours');
            $table->boolean('shuffle_options')->default(true)->after('pass_percent');
            $table->boolean('require_fullscreen')->default(false)->after('shuffle_options');
        });

        Schema::table('tests', function (Blueprint $table) {
            $table->decimal('pass_percent', 5, 2)->nullable()->after('total_marks');
            $table->boolean('require_fullscreen')->default(false)->after('pass_percent');
            $table->timestamp('reminded_at')->nullable()->after('expires_at');
            $table->timestamp('invited_at')->nullable()->after('reminded_at');
        });
    }

    public function down(): void
    {
        Schema::table('tests', fn (Blueprint $t) => $t->dropColumn(['pass_percent', 'require_fullscreen', 'reminded_at', 'invited_at']));
        Schema::table('test_profiles', fn (Blueprint $t) => $t->dropColumn(['start_window_hours', 'pass_percent', 'shuffle_options', 'require_fullscreen']));
        Schema::dropIfExists('lookups');
        Schema::dropIfExists('audit_logs');
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn(['role', 'is_active']));
    }
};
