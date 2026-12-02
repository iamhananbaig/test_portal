<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Candidate;
use App\Models\Lookup;
use App\Support\Audit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Managed department and designation lists. People store the name, so a rename is carried through to
 * everyone who has it; deactivating hides it from forms but keeps it on existing people.
 */
class LookupController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $request->validate(['type' => ['nullable', Rule::in(Lookup::TYPES)]]);

        $lookups = Lookup::query()
            ->when($request->filled('type'), fn ($q) => $q->where('type', $request->input('type')))
            ->orderBy('type')
            ->orderBy('name')
            ->get();

        $counts = collect(Lookup::TYPES)->mapWithKeys(fn ($type) => [
            $type => Candidate::query()->whereNotNull($type)->groupBy($type)->selectRaw("{$type} as name, count(*) as total")->pluck('total', 'name'),
        ]);

        return response()->json([
            'data' => $lookups->map(fn (Lookup $l) => [
                'id' => $l->id,
                'type' => $l->type,
                'name' => $l->name,
                'is_active' => $l->is_active,
                'people_count' => (int) ($counts[$l->type][$l->name] ?? 0),
            ]),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'type' => ['required', Rule::in(Lookup::TYPES)],
            'name' => ['required', 'string', 'max:255', Rule::unique('lookups')->where('type', $request->input('type'))],
        ]);

        $lookup = Lookup::create(['type' => $data['type'], 'name' => trim($data['name']), 'is_active' => true]);

        return response()->json(['data' => $lookup], 201);
    }

    public function update(Request $request, Lookup $lookup): JsonResponse
    {
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:255', Rule::unique('lookups')->where('type', $lookup->type)->ignore($lookup)],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        DB::transaction(function () use ($lookup, $data) {
            $old = $lookup->name;
            $lookup->update($data);

            if (isset($data['name']) && $data['name'] !== $old) {
                $moved = Candidate::where($lookup->type, $old)->update([$lookup->type => $data['name']]);
                if ($moved) {
                    Audit::log('renamed', "Renamed {$lookup->type} on {$moved} people", $lookup, [$lookup->type => [$old, $data['name']]]);
                }
            }
        });

        return response()->json(['data' => $lookup->fresh()]);
    }
}
