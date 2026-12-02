<?php

namespace App\Providers;

use App\Models\Test;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Foundation\DevCommands;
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
        $this->registerDevCommands();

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

    /**
     * `composer dev` processes. Octane registers `octane:start` as the server, which fails on a
     * machine without an Octane runtime (Docker uses FrankenPHP), so fall back to `artisan serve`.
     * The scheduler is included because test expiry and auto-submission depend on it.
     */
    private function registerDevCommands(): void
    {
        if (! class_exists(DevCommands::class)) {
            return;
        }

        $octaneRuntime = file_exists(base_path('frankenphp'))
            || file_exists(base_path('rr'))
            || extension_loaded('swoole')
            || extension_loaded('openswoole');

        if (! $octaneRuntime) {
            DevCommands::artisan('serve', 'server');
        }

        DevCommands::artisan('schedule:work', 'scheduler');
    }
}
