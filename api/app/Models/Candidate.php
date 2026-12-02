<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A person who takes tests: a job candidate, and later possibly an employee (probation → confirmed).
 * Tests link to this record (candidate_id), so changing the employee ID never breaks history.
 */
#[Fillable([
    'name', 'cnic', 'employee_id', 'department', 'designation', 'employment_status', 'hired_on', 'confirmed_on',
    'left_on', 'leaving_reason', 'leaving_remarks',
    'email', 'phone', 'cv_path', 'excel_score', 'excel_remarks',
])]
#[Hidden([])]
class Candidate extends Model
{
    use Auditable, HasFactory;

    public const STATUS_CANDIDATE = 'candidate';

    public const STATUS_PROBATION = 'probation';

    public const STATUS_CONFIRMED = 'confirmed';

    public const STATUS_LEFT = 'left';

    public const STATUSES = [self::STATUS_CANDIDATE, self::STATUS_PROBATION, self::STATUS_CONFIRMED, self::STATUS_LEFT];

    public const LEAVING_REASONS = ['resigned', 'terminated', 'contract_ended', 'other'];

    /** @var array<string, mixed> */
    protected $attributes = ['employment_status' => self::STATUS_CANDIDATE];

    protected function casts(): array
    {
        return [
            'hired_on' => 'date',
            'confirmed_on' => 'date',
            'left_on' => 'date',
        ];
    }

    protected static function booted(): void
    {
        static::saving(function (Candidate $candidate) {
            // An employee ID means they've been hired: a candidate who gets one moves to probation.
            if (filled($candidate->employee_id) && $candidate->employment_status === self::STATUS_CANDIDATE) {
                $candidate->employment_status = self::STATUS_PROBATION;
                $candidate->hired_on ??= now()->toDateString();
            }

            // Leaving details only make sense while marked as left.
            if ($candidate->employment_status !== self::STATUS_LEFT) {
                $candidate->left_on = null;
                $candidate->leaving_reason = null;
                $candidate->leaving_remarks = null;
            }
        });
    }

    public function tests(): HasMany
    {
        return $this->hasMany(Test::class);
    }

    public function employeeIdChanges(): HasMany
    {
        return $this->hasMany(EmployeeIdChange::class)->latest('changed_at')->latest('id');
    }
}
