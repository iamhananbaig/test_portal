<?php

namespace App\Models\Concerns;

use App\Support\Audit;

/** Records create / update / delete in the audit trail (admin-made changes only; see Audit::log). */
trait Auditable
{
    public static function bootAuditable(): void
    {
        static::created(function ($model) {
            Audit::log('created', Audit::type($model).' created', $model, Audit::snapshot($model));
        });

        static::updated(function ($model) {
            $changes = Audit::diff($model);
            if ($changes) {
                $fields = implode(', ', array_map(fn ($k) => str_replace('_', ' ', $k), array_keys($changes)));
                Audit::log('updated', "Changed {$fields}", $model, $changes);
            }
        });

        static::deleted(function ($model) {
            Audit::log('deleted', Audit::type($model).' deleted', $model, Audit::snapshot($model, true));
        });
    }
}
