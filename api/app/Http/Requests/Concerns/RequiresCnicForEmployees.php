<?php

namespace App\Http\Requests\Concerns;

use App\Models\Candidate;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\RequiredIf;

/**
 * Employees sign in for tests with their employee ID and CNIC, so anyone who will have an employee
 * ID after this request must also have a CNIC — sent in the request, or already on file.
 */
trait RequiresCnicForEmployees
{
    protected function cnicRequiredForEmployees(): RequiredIf
    {
        return Rule::requiredIf(function () {
            $person = $this->route('candidate');
            $person = $person instanceof Candidate ? $person : null;

            $employeeId = $this->has('employee_id') ? $this->input('employee_id') : $person?->employee_id;
            $cnic = $this->has('cnic') ? $this->input('cnic') : $person?->cnic;

            return filled($employeeId) && blank($cnic);
        });
    }

    protected function cnicRequiredMessage(): string
    {
        return 'CNIC is required for employees — they use it with their employee ID to sign in for tests.';
    }
}
