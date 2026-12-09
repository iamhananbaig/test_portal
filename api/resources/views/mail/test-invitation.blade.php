<x-mail::message>
# Hello {{ $test->candidate_name }},

You have been invited to take an online test.

<x-mail::panel>
**Test ID:** {{ $test->test_id }}<br>
@if ($test->title)
**Test:** {{ $test->title }}<br>
@endif
**Time allowed:** {{ $test->duration_minutes }} minutes<br>
@if ($test->available_from)
**Opens:** {{ $test->available_from->format('d-M-Y, g:i A T') }}<br>
@endif
**Start by:** {{ $test->expires_at?->format('d-M-Y, g:i A T') }}
</x-mail::panel>

<x-mail::button :url="$link">
Open the test
</x-mail::button>

The timer starts when you press **Start test**, and can't be paused. Use a laptop or desktop with a steady connection, and stay on the test page — switching tabs or windows is recorded.

Thanks,<br>
{{ config('app.name') }}
</x-mail::message>
