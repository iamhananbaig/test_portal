<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\RequiresCnicForEmployees;
use App\Models\Candidate;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateCandidateRequest extends FormRequest
{
    use RequiresCnicForEmployees;

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        // Treat blank optional identifiers as "not set" so they don't collide on the unique index.
        $this->merge(collect(['cnic', 'employee_id', 'department', 'designation', 'email', 'phone'])
            ->filter(fn ($f) => $this->has($f) && trim((string) $this->input($f)) === '')
            ->mapWithKeys(fn ($f) => [$f => null])
            ->all());
    }

    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:255'],
            // Hiring tests usually happen before a CNIC is collected.
            'cnic' => ['nullable', $this->cnicRequiredForEmployees(), 'string', 'regex:/^\d{5}-\d{7}-\d$/', Rule::unique('candidates', 'cnic')->ignore($this->route('candidate'))],
            'employee_id' => ['nullable', 'string', 'max:50', Rule::unique('candidates', 'employee_id')->ignore($this->route('candidate'))],
            'employee_id_reason' => ['nullable', 'string', 'max:255'],
            'department' => ['nullable', 'string', 'max:255', Rule::exists('lookups', 'name')->where('type', 'department')],
            'designation' => ['nullable', 'string', 'max:255', Rule::exists('lookups', 'name')->where('type', 'designation')],
            'employment_status' => ['sometimes', Rule::in(Candidate::STATUSES)],
            'hired_on' => ['nullable', 'date'],
            'confirmed_on' => ['nullable', 'date'],
            'left_on' => ['nullable', 'required_if:employment_status,left', 'date'],
            'leaving_reason' => ['nullable', 'required_if:employment_status,left', Rule::in(Candidate::LEAVING_REASONS)],
            'leaving_remarks' => ['nullable', 'string', 'max:500'],
            'email' => ['nullable', 'email', 'max:255'],
            'phone' => ['nullable', 'string', 'max:20'],
        ];
    }

    public function messages(): array
    {
        return [
            'department.exists' => 'Choose a department from the list (add new ones under Settings → Departments).',
            'designation.exists' => 'Choose a designation from the list (add new ones under Settings → Designations).',
            'cnic.regex' => 'CNIC must look like 35202-1234567-1.',
            'cnic.required' => $this->cnicRequiredMessage(),
            'cnic.unique' => 'Another person already has this CNIC.',
            'employee_id.unique' => 'Another person already has this employee ID.',
        ];
    }
}
