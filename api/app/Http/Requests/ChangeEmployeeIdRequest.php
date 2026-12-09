<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class ChangeEmployeeIdRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'employee_id' => ['nullable', 'string', 'max:50', Rule::unique('candidates', 'employee_id')->ignore($this->route('candidate'))],
            'reason' => ['required', 'string', 'max:255'],
        ];
    }

    /** Employees sign in for tests with employee ID + CNIC: no ID without a CNIC on file. */
    public function after(): array
    {
        return [function (Validator $validator) {
            if (filled($this->input('employee_id')) && blank($this->route('candidate')?->cnic)) {
                $validator->errors()->add('employee_id', 'Add this person\'s CNIC first — employees use it with their employee ID to sign in for tests.');
            }
        }];
    }

    public function messages(): array
    {
        return ['employee_id.unique' => 'Another person already has this employee ID.'];
    }
}
