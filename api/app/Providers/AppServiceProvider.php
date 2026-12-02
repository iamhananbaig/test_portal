<?php

namespace App\Providers;

use App\Models\Test;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        RateLimiter::for('login', function (Request $request) {
            return Limit::perMinute(5)->by($request->input('email', '').'|'.$request->ip());
        });

        RateLimiter::for('refresh', function (Request $request) {
            return Limit::perMinute(20)->by($request->ip());
        });

        RateLimiter::for('candidate', function (Request $request) {
            $test = $request->route('test');
            $testId = $test instanceof Test ? $test->test_id : $test;

            // Test-scoped routes are keyed by test ID so candidates sharing an office IP (NAT)
            // don't throttle each other. Unscoped routes (/validate, ID guessing) stay per-IP.
            if (is_string($testId) && $testId !== '') {
                return Limit::perMinute(120)->by('candidate-test:'.$testId);
            }

            return Limit::perMinute(30)->by('candidate-ip:'.$request->ip());
        });

        RateLimiter::for('admin', function (Request $request) {
            return Limit::perMinute(120)->by($request->user()?->id ?? $request->ip());
        });
    }
}
