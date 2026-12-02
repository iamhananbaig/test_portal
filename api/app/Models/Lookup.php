<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

/** A managed list value: a department or a designation. People store the name. */
#[Fillable(['type', 'name', 'is_active'])]
class Lookup extends Model
{
    use Auditable, HasFactory;

    public const TYPES = ['department', 'designation'];

    protected function casts(): array
    {
        return ['is_active' => 'boolean'];
    }

    /** @return list<string> active names of a type, alphabetically */
    public static function activeNames(string $type): array
    {
        return static::where('type', $type)->where('is_active', true)->orderBy('name')->pluck('name')->all();
    }
}
