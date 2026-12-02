<?php

use Illuminate\Support\Facades\Schedule;

Schedule::command('app:mark-expired-tests')->everyMinute();

Schedule::command('app:send-test-reminders')->everyFifteenMinutes();
