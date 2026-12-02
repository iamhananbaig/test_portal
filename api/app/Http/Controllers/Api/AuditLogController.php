<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuditLogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'user_id' => ['nullable', 'integer'],
            'subject_type' => ['nullable', 'string', 'max:40'],
            'subject_id' => ['nullable', 'integer'],
            'search' => ['nullable', 'string', 'max:255'],
        ]);

        $query = AuditLog::query()
            ->when($request->filled('from'), fn ($q) => $q->where('created_at', '>=', CarbonImmutable::parse($request->input('from'))->startOfDay()))
            ->when($request->filled('to'), fn ($q) => $q->where('created_at', '<=', CarbonImmutable::parse($request->input('to'))->endOfDay()))
            ->when($request->filled('user_id'), fn ($q) => $q->where('user_id', $request->integer('user_id')))
            ->when($request->filled('subject_type'), fn ($q) => $q->where('subject_type', $request->input('subject_type')))
            ->when($request->filled('subject_id'), fn ($q) => $q->where('subject_id', $request->integer('subject_id')))
            ->when($request->filled('search'), function ($q) use ($request) {
                $like = '%'.str_replace(['%', '_'], ['\\%', '\\_'], $request->input('search')).'%';
                $q->where(fn ($w) => $w->where('summary', 'like', $like)->orWhere('subject_label', 'like', $like)->orWhere('user_name', 'like', $like));
            })
            ->orderByDesc('created_at')
            ->orderByDesc('id');

        $page = $query->paginate(min((int) $request->input('per_page', 50), 100));

        return response()->json([
            'data' => $page->items(),
            'meta' => ['total' => $page->total(), 'last_page' => $page->lastPage(), 'current_page' => $page->currentPage(), 'per_page' => $page->perPage()],
            'subject_types' => AuditLog::query()->distinct()->orderBy('subject_type')->pluck('subject_type'),
        ]);
    }
}
