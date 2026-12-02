<?php

namespace App\Http\Requests;

use App\Models\Candidate;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** Mark an employee as having left (resigned, terminated, contract ended…). */
class LeaveEmploymentRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'left_on' => ['required', 'date'],
            'leaving_reason' => ['required', Rule::in(Candidate::LEAVING_REASONS)],
            'leaving_remarks' => ['nullable', 'string', 'max:500'],
        ];
    }
}
