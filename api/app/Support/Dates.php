<?php

namespace App\Support;

use Illuminate\Support\Carbon;

class Dates
{
    /**
     * A time sent by a browser (usually ISO 8601 in UTC, "…Z") or passed in code, converted to the
     * app's timezone. Eloquent and the query builder store a date's wall-clock time without
     * converting it, so a UTC value would otherwise be saved hours off when APP_TIMEZONE isn't UTC.
     */
    public static function fromClient(\DateTimeInterface|string $value): Carbon
    {
        return Carbon::parse($value)->setTimezone(config('app.timezone'));
    }
}
