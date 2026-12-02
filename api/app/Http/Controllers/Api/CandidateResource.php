<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class CandidateResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'cnic' => $this->cnic,
            'employee_id' => $this->employee_id,
            'department' => $this->department,
            'designation' => $this->designation,
            'employment_status' => $this->employment_status,
            'hired_on' => $this->hired_on?->toDateString(),
            'confirmed_on' => $this->confirmed_on?->toDateString(),
            'left_on' => $this->left_on?->toDateString(),
            'leaving_reason' => $this->leaving_reason,
            'leaving_remarks' => $this->leaving_remarks,
            'email' => $this->email,
            'phone' => $this->phone,
            'cv_path' => $this->cv_path,
            'excel_score' => $this->excel_score !== null ? (float) $this->excel_score : null,
            'excel_remarks' => $this->excel_remarks,
            'tests_count' => $this->whenCounted('tests'),
            'created_at' => $this->created_at,
        ];
    }
}
