<?php

namespace App\Models;

use App\Models\Concerns\Auditable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable(['name', 'duration_minutes', 'start_window_hours', 'pass_percent', 'shuffle_options', 'require_fullscreen'])]
#[Hidden([])]
class TestProfile extends Model
{
    use Auditable, HasFactory;

    protected function casts(): array
    {
        return [
            'duration_minutes' => 'integer',
            'start_window_hours' => 'integer',
            'pass_percent' => 'float',
            'shuffle_options' => 'boolean',
            'require_fullscreen' => 'boolean',
        ];
    }

    public function categories(): HasMany
    {
        return $this->hasMany(TestProfileCategory::class);
    }
}
