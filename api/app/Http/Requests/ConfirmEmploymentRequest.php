<?php

namespace App\Http\Requests;

/** Confirm employment after probation; same fields as hiring, records confirmed_on. */
class ConfirmEmploymentRequest extends HireCandidateRequest
{
    protected function dateField(): string
    {
        return 'confirmed_on';
    }
}
