<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * `role:admin,hr` — only these roles may use the route. Deactivated accounts are refused everywhere
 * (their existing tokens stop working immediately).
 */
class EnsureRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();

        if (! $user || ! $user->is_active) {
            return response()->json(['message' => 'Your account is deactivated. Ask an administrator.'], 403);
        }

        if ($roles && ! $user->hasRole(...$roles)) {
            return response()->json(['message' => 'Your role does not allow this. Ask an administrator.'], 403);
        }

        return $next($request);
    }
}
