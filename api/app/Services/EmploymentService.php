<?php

namespace App\Services;

use App\Models\Candidate;
use Illuminate\Support\Facades\DB;

/**
 * Hiring, confirmation and employee-ID changes. Every change of employee_id goes through here so it is
 * recorded in employee_id_changes (old ID, new ID, reason, who, when).
 */
class EmploymentService
{
    /**
     * Candidate → probation. The employee ID is optional (some hires get one only on confirmation).
     *
     * @param  array{hired_on: string, employee_id?: ?string, department?: ?string, designation?: ?string, cnic?: ?string}  $data
     */
    public function hire(Candidate $candidate, array $data, ?int $userId): Candidate
    {
        return DB::transaction(function () use ($candidate, $data, $userId) {
            $this->fillProfile($candidate, $data);
            $rehire = $candidate->employment_status === Candidate::STATUS_LEFT;
            $candidate->employment_status = Candidate::STATUS_PROBATION;
            $candidate->hired_on = $data['hired_on'];
            if ($rehire) {
                $candidate->confirmed_on = null;
            }

            if (array_key_exists('employee_id', $data)) {
                $this->setEmployeeId($candidate, $data['employee_id'], $rehire ? 'Rehired' : 'Hired', $userId);
            }

            $candidate->save();

            return $candidate;
        });
    }

    /**
     * Probation → confirmed, usually with the permanent employee ID replacing the probation one.
     *
     * @param  array{confirmed_on: string, employee_id?: ?string, department?: ?string, designation?: ?string, cnic?: ?string}  $data
     */
    public function confirm(Candidate $candidate, array $data, ?int $userId): Candidate
    {
        return DB::transaction(function () use ($candidate, $data, $userId) {
            $this->fillProfile($candidate, $data);
            $candidate->employment_status = Candidate::STATUS_CONFIRMED;
            $candidate->confirmed_on = $data['confirmed_on'];
            $candidate->hired_on ??= $data['confirmed_on'];

            if (array_key_exists('employee_id', $data)) {
                $this->setEmployeeId($candidate, $data['employee_id'], 'Confirmed after probation', $userId);
            }

            $candidate->save();

            return $candidate;
        });
    }

    /**
     * Probation/confirmed → left (resigned, terminated…). The record, employee ID and test history
     * are kept so past scores still appear in reports for the periods they worked.
     *
     * @param  array{left_on: string, leaving_reason: string, leaving_remarks?: ?string}  $data
     */
    public function leave(Candidate $candidate, array $data): Candidate
    {
        $candidate->employment_status = Candidate::STATUS_LEFT;
        $candidate->left_on = $data['left_on'];
        $candidate->leaving_reason = $data['leaving_reason'];
        $candidate->leaving_remarks = $data['leaving_remarks'] ?? null;
        $candidate->save();

        return $candidate;
    }

    /** Change the employee ID on its own (correction, re-numbering), with a reason. */
    public function changeEmployeeId(Candidate $candidate, ?string $employeeId, string $reason, ?int $userId): Candidate
    {
        return DB::transaction(function () use ($candidate, $employeeId, $reason, $userId) {
            $this->setEmployeeId($candidate, $employeeId, $reason, $userId);
            $candidate->save();

            return $candidate;
        });
    }

    /**
     * Set the ID on the (unsaved) model and log it when it actually changes. Callers save.
     */
    public function setEmployeeId(Candidate $candidate, ?string $employeeId, string $reason, ?int $userId): void
    {
        $employeeId = filled($employeeId) ? trim($employeeId) : null;
        $old = $candidate->getOriginal('employee_id');

        if ($old === $employeeId) {
            return;
        }

        $candidate->employee_id = $employeeId;

        if ($candidate->exists) {
            $candidate->employeeIdChanges()->create([
                'old_employee_id' => $old,
                'new_employee_id' => $employeeId,
                'reason' => $reason,
                'changed_by' => $userId,
                'changed_at' => now(),
            ]);
        }
    }

    /** @param  array<string, mixed>  $data */
    private function fillProfile(Candidate $candidate, array $data): void
    {
        foreach (['department', 'designation', 'cnic'] as $field) {
            if (array_key_exists($field, $data)) {
                $candidate->{$field} = filled($data[$field]) ? $data[$field] : null;
            }
        }
    }
}
