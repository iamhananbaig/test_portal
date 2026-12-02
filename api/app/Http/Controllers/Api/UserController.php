<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/** Admin accounts and their roles. There must always be at least one active admin. */
class UserController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'data' => User::orderBy('name')->get(['id', 'name', 'email', 'role', 'is_active', 'created_at']),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            'password' => ['required', 'string', Password::min(8)],
            'role' => ['required', Rule::in(User::ROLES)],
        ]);

        $user = User::create($data + ['is_active' => true]);

        return response()->json(['data' => $user->only('id', 'name', 'email', 'role', 'is_active', 'created_at')], 201);
    }

    public function update(Request $request, User $user): JsonResponse
    {
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'email' => ['sometimes', 'required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user)],
            'password' => ['nullable', 'string', Password::min(8)],
            'role' => ['sometimes', Rule::in(User::ROLES)],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $losesAdmin = (isset($data['role']) && $data['role'] !== User::ROLE_ADMIN)
            || (array_key_exists('is_active', $data) && ! $data['is_active']);

        if ($losesAdmin && $user->is(auth('api')->user())) {
            return response()->json(['message' => 'You cannot remove your own admin access or deactivate yourself.'], 422);
        }
        if ($losesAdmin && $user->role === User::ROLE_ADMIN
            && User::where('role', User::ROLE_ADMIN)->where('is_active', true)->whereKeyNot($user->id)->doesntExist()) {
            return response()->json(['message' => 'At least one active admin is required.'], 422);
        }

        if (empty($data['password'])) {
            unset($data['password']);
        }

        $user->update($data);

        return response()->json(['data' => $user->only('id', 'name', 'email', 'role', 'is_active', 'created_at')]);
    }
}
