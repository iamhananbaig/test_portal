<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Something the candidate's browser reported during a test that may indicate cheating:
 * leaving the tab, switching window, copy/paste, or reopening the test page.
 */
#[Fillable(['test_id', 'type', 'question_number', 'duration_seconds', 'occurred_at'])]
class TestEvent extends Model
{
    public const TAB_HIDDEN = 'tab_hidden';

    public const WINDOW_BLUR = 'window_blur';

    public const COPY = 'copy';

    public const PASTE = 'paste';

    public const PAGE_RELOAD = 'page_reload';

    public const FULLSCREEN_EXIT = 'fullscreen_exit';

    public const TYPES = [self::TAB_HIDDEN, self::WINDOW_BLUR, self::COPY, self::PASTE, self::PAGE_RELOAD, self::FULLSCREEN_EXIT];

    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['occurred_at' => 'datetime'];
    }

    public function test(): BelongsTo
    {
        return $this->belongsTo(Test::class);
    }
}
