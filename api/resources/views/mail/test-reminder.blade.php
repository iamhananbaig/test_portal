<x-mail::message>
# Hello {{ $test->candidate_name }},

A reminder that your test hasn't been started yet. It must be started by **{{ $test->expires_at?->format('d-M-Y, g:i A T') }}**.

<x-mail::panel>
**Test ID:** {{ $test->test_id }}<br>
**Time allowed:** {{ $test->duration_minutes }} minutes
</x-mail::panel>

<x-mail::button :url="$link">
Open the test
</x-mail::button>

Thanks,<br>
{{ config('app.name') }}
</x-mail::message>
