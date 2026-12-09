<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasManyThrough;
use Illuminate\Database\Eloquent\Relations\HasOne;

#[Fillable([
    'test_id',
    'title',
    'candidate_name',
    'candidate_cnic',
    'candidate_id',
    'duration_minutes',
    'total_marks',
    'pass_percent',
    'require_fullscreen',
    'status',
    'started_at',
    'available_from',
    'expires_at',
    'reminded_at',
    'invited_at',
    'ends_at',
    'submitted_at',
    'submission_method',
])]
#[Hidden([])]
class Test extends Model
{
    use Auditable, HasFactory;

    public $timestamps = false;

    protected function casts(): array
    {
        return [
            'total_marks' => 'decimal:2',
            'duration_minutes' => 'integer',
            'started_at' => 'datetime',
            'available_from' => 'datetime',
            'expires_at' => 'datetime',
            'reminded_at' => 'datetime',
            'invited_at' => 'datetime',
            'pass_percent' => 'float',
            'require_fullscreen' => 'boolean',
            'ends_at' => 'datetime',
            'submitted_at' => 'datetime',
            'created_at' => 'datetime',
        ];
    }

    public function test_questions(): HasMany
    {
        return $this->hasMany(TestQuestion::class);
    }

    public function questions(): HasManyThrough
    {
        return $this->hasManyThrough(Question::class, TestQuestion::class);
    }

    public function candidateAnswers(): HasMany
    {
        return $this->hasMany(CandidateAnswer::class);
    }

    public function candidate(): BelongsTo
    {
        return $this->belongsTo(Candidate::class);
    }

    public function events(): HasMany
    {
        return $this->hasMany(TestEvent::class)->orderBy('occurred_at');
    }

    /** Tab switches + window switches: the headline "left the test" count. */
    public function leftTestEvents(): HasMany
    {
        return $this->hasMany(TestEvent::class)->whereIn('type', [TestEvent::TAB_HIDDEN, TestEvent::WINDOW_BLUR]);
    }

    public function result(): HasOne
    {
        return $this->hasOne(Result::class);
    }

    /** Pass / fail once graded, when a pass mark is set; null otherwise. */
    public function passed(): ?bool
    {
        if ($this->pass_percent === null || ! $this->result || (float) $this->total_marks <= 0) {
            return null;
        }

        return ((float) $this->result->total_obtained / (float) $this->total_marks * 100) >= $this->pass_percent;
    }

    /** A ready test whose start window hasn't opened yet. */
    public function notOpenYet(): bool
    {
        return $this->status === 'ready' && $this->available_from !== null && now()->lessThan($this->available_from);
    }

    public function scopeByStatus(Builder $query, string $status): Builder
    {
        return $query->where('status', $status);
    }
}
