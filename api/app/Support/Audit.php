<?php

namespace App\Support;

use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;

/**
 * Audit trail writer (same design as the other finance apps). Model changes are recorded by the
 * Auditable trait; actions that aren't a plain model save (marks finalised, bulk updates, sign-in)
 * call Audit::log() directly. Only changes made by a signed-in admin user are recorded — candidates
 * answering tests and the scheduler are not.
 */
class Audit
{
    /** Attributes never written to the log. */
    private const IGNORED = ['created_at', 'updated_at', 'password', 'remember_token'];

    /** @param  array<string, array{0: mixed, 1: mixed}>  $changes  field => [old, new] */
    public static function log(string $action, string $summary, ?Model $subject = null, array $changes = [], ?string $subjectType = null, ?User $user = null): ?AuditLog
    {
        // Only a request that carries an admin's token is attributed to them. Candidate routes never
        // send one, so their activity can't be credited to a previously signed-in admin (Octane
        // keeps state between requests).
        if (! $user && request()?->bearerToken()) {
            $user = auth('api')->user();
        }
        if (! $user instanceof User) {
            return null;
        }

        return AuditLog::create([
            'user_id' => $user->id,
            'user_name' => $user->name,
            'action' => $action,
            'subject_type' => $subjectType ?? ($subject ? self::type($subject) : 'System'),
            'subject_id' => $subject?->getKey(),
            'subject_label' => $subject ? self::label($subject) : null,
            'summary' => mb_substr($summary, 0, 500),
            'changes' => $changes ?: null,
            'ip_address' => request()?->ip(),
        ]);
    }

    /** field => [old, new] for a model that was just updated. */
    public static function diff(Model $model): array
    {
        $changes = [];
        foreach ($model->getChanges() as $key => $new) {
            if (in_array($key, self::IGNORED, true) || in_array($key, $model->getHidden(), true)) {
                continue;
            }
            $old = self::normalise($model->getOriginal($key));
            $new = self::normalise($model->getAttribute($key));
            if ($old !== $new) {
                $changes[$key] = [$old, $new];
            }
        }

        return $changes;
    }

    /** field => [null, value] (created) or [value, null] (deleted). */
    public static function snapshot(Model $model, bool $asOld = false): array
    {
        $out = [];
        foreach (array_keys($model->getAttributes()) as $key) {
            if (in_array($key, self::IGNORED, true) || in_array($key, $model->getHidden(), true) || $key === $model->getKeyName()) {
                continue;
            }
            $value = self::normalise($model->getAttribute($key));
            if ($value === null || $value === '' || is_array($value)) {
                continue;
            }
            $out[$key] = $asOld ? [$value, null] : [null, $value];
        }

        return $out;
    }

    public static function type(Model $model): string
    {
        return match (class_basename($model)) {
            'Candidate' => 'Person',
            'Lookup' => ucfirst((string) $model->getAttribute('type')),
            default => class_basename($model),
        };
    }

    public static function label(Model $model): string
    {
        return match (true) {
            isset($model->test_id) && is_string($model->test_id) => $model->test_id.' · '.($model->candidate_name ?? ''),
            isset($model->name) => (string) $model->name,
            isset($model->text) => mb_strimwidth((string) $model->text, 0, 80, '…'),
            default => class_basename($model).' #'.$model->getKey(),
        };
    }

    private static function normalise(mixed $value): mixed
    {
        if ($value instanceof \BackedEnum) {
            return $value->value;
        }
        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d H:i');
        }
        if (is_numeric($value) && ! is_bool($value)) {
            return round((float) $value, 4) == (int) $value ? (int) $value : round((float) $value, 4);
        }

        return $value;
    }
}
