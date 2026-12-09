<?php

use App\Models\User;
use Illuminate\Support\Facades\Hash;

it('creates an active admin with the typed password', function () {
    $this->artisan('app:create-admin', ['email' => 'Boss@Example.com', '--name' => 'Boss'])
        ->expectsQuestion('Password (at least 8 characters)', 'secret-pass')
        ->assertSuccessful();

    $user = User::where('email', 'boss@example.com')->sole();
    expect($user->name)->toBe('Boss')
        ->and($user->role)->toBe(User::ROLE_ADMIN)
        ->and($user->is_active)->toBeTrue()
        ->and(Hash::check('secret-pass', $user->password))->toBeTrue();
});

it('promotes and reactivates an existing account', function () {
    $user = User::factory()->create(['email' => 'hr@example.com', 'name' => 'HR', 'role' => User::ROLE_HR, 'is_active' => false]);

    $this->artisan('app:create-admin', ['email' => 'hr@example.com'])
        ->expectsQuestion('Password (at least 8 characters)', 'new-password')
        ->assertSuccessful();

    $user->refresh();
    expect($user->name)->toBe('HR')->and($user->role)->toBe(User::ROLE_ADMIN)->and($user->is_active)->toBeTrue();
});

it('rejects a short password', function () {
    $this->artisan('app:create-admin', ['email' => 'x@example.com'])
        ->expectsQuestion('Password (at least 8 characters)', 'short')
        ->assertFailed();

    expect(User::where('email', 'x@example.com')->exists())->toBeFalse();
});
