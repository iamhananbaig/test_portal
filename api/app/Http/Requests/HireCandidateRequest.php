<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\RequiresCnicForEmployees;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** Mark as hired (candidate → probation). */
class HireCandidateRequest extends FormRequest
{
    use RequiresCnicForEmployees;

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->merge(collect(['cnic', 'employee_id', 'department', 'designation'])
            ->filter(fn ($f) => $this->has($f) && trim((string) $this->input($f)) === '')
            ->mapWithKeys(fn ($f) => [$f => null])
            ->all());
    }

    public function rules(): array
    {
        $candidate = $this->route('candidate');

        return [
            $this->dateField() => ['required', 'date'],
            'employee_id' => ['nullable', 'string', 'max:50', Rule::unique('candidates', 'employee_id')->ignore($candidate)],
            'department' => ['nullable', 'string', 'max:255', Rule::exists('lookups', 'name')->where('type', 'department')],
            'designation' => ['nullable', 'string', 'max:255', Rule::exists('lookups', 'name')->where('type', 'designation')],
            'cnic' => ['nullable', $this->cnicRequiredForEmployees(), 'string', 'regex:/^\d{5}-\d{7}-\d$/', Rule::unique('candidates', 'cnic')->ignore($candidate)],
        ];
    }

    /** The date this action records. */
    protected function dateField(): string
    {
        return 'hired_on';
    }

    public function messages(): array
    {
        return [
            'department.exists' => 'Choose a department from the list (add new ones under Settings → Departments).',
            'designation.exists' => 'Choose a designation from the list (add new ones under Settings → Designations).',
            'cnic.regex' => 'CNIC must look like 35202-1234567-1.',
            'cnic.required' => $this->cnicRequiredMessage(),
            'employee_id.unique' => 'Another person already has this employee ID.',
        ];
    }
}
