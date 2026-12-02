<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One audit-trail entry. Append-only: written by App\Support\Audit, never updated. */
class AuditLog extends Model
{
    public const UPDATED_AT = null;

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['changes' => 'array', 'created_at' => 'datetime'];
    }
}
