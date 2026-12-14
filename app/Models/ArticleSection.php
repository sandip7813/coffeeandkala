<?php

namespace App\Models;

use Database\Factories\ArticleSectionFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphMany;
use Illuminate\Database\Eloquent\Relations\MorphOne;

class ArticleSection extends Model
{
    /** @use HasFactory<ArticleSectionFactory> */
    use HasFactory;

    // A section carries at most one of these — never both at once (see the
    // Content-tab media-type toggle on the admin form).
    public const MEDIA_IMAGE = 'image';

    public const MEDIA_VIDEO = 'video';

    public const IMAGE_LEFT = 'left';

    public const IMAGE_RIGHT = 'right';

    public const IMAGE_CENTER = 'center';

    // 'beside' always means "on the side opposite the image" — there's no
    // independent left/right choice for content, which is what used to let
    // image_position and content_position both be set to 'left' at once.
    public const CONTENT_BESIDE = 'beside';

    public const CONTENT_STANDALONE = 'standalone';

    // What appears on the side opposite the video: the section's own
    // `content` field ('text'), a dedicated upload ('image'), or nothing.
    public const VIDEO_COMPANION_TEXT = 'text';

    public const VIDEO_COMPANION_IMAGE = 'image';

    public const VIDEO_COMPANION_NONE = 'none';

    // The element a section's title/subtitle renders as, chosen per field
    // on the admin form — 'p' is offered as "Normal" (not a heading).
    public const HEADING_LEVELS = [
        'p' => 'Normal',
        'h1' => 'H1',
        'h2' => 'H2',
        'h3' => 'H3',
        'h4' => 'H4',
    ];

    public const DEFAULT_TITLE_LEVEL = 'h2';

    public const DEFAULT_SUBTITLE_LEVEL = 'h3';

    /**
     * Cleans a section's submitted booking/visit links into what's stored:
     * rows with both a label and an http(s) URL, trimmed, in order — blank
     * or incomplete rows (an abandoned "Add Link") are dropped. Null when
     * none remain. Validation already rejects incomplete rows on save; this
     * also guards the unvalidated admin preview.
     *
     * @return list<array{label: string, url: string}>|null
     */
    public static function normalizeLinks(mixed $links): ?array
    {
        $normalized = collect(is_array($links) ? $links : [])
            ->filter(fn (mixed $link): bool => is_array($link))
            ->map(fn (array $link): array => [
                'label' => trim((string) ($link['label'] ?? '')),
                'url' => trim((string) ($link['url'] ?? '')),
            ])
            ->filter(fn (array $link): bool => $link['label'] !== ''
                && preg_match('#^https?://#i', $link['url']) === 1
                && filter_var($link['url'], FILTER_VALIDATE_URL) !== false)
            ->values()
            ->all();

        return $normalized === [] ? null : $normalized;
    }

    /**
     * $level if it's one of HEADING_LEVELS, else $default.
     */
    public static function headingLevel(mixed $level, string $default): string
    {
        return is_string($level) && array_key_exists($level, self::HEADING_LEVELS) ? $level : $default;
    }

    protected $fillable = [
        'article_id',
        'sort_order',
        'title',
        'title_level',
        'subtitle',
        'subtitle_level',
        'media_type',
        'content',
        'links',
        'image_position',
        'content_position',
        'youtube_url',
        'youtube_position',
        'video_companion_type',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'is_active' => 'boolean',
            'links' => 'array',
        ];
    }

    public function article(): BelongsTo
    {
        return $this->belongsTo(Article::class);
    }

    /**
     * Only active sections should render on the frontend — this scopes to
     * that; the admin list/edit views intentionally show every section
     * regardless of this flag.
     */
    public function scopeActive(Builder $query): Builder
    {
        return $query->where('is_active', true);
    }

    /**
     * The section's single positioned image (media_type = 'image').
     */
    public function image(): MorphOne
    {
        return $this->morphOne(MediaFile::class, 'mediable')->where('role', 'section-image');
    }

    /**
     * The section's additional image gallery — independent of media_type,
     * available alongside either an image or a video.
     */
    public function galleryImages(): MorphMany
    {
        return $this->morphMany(MediaFile::class, 'mediable')->where('role', 'gallery')->orderBy('sort_order');
    }

    /**
     * The image shown on the side opposite the YouTube video, when
     * video_companion_type is 'image'.
     */
    public function videoCompanionImage(): MorphOne
    {
        return $this->morphOne(MediaFile::class, 'mediable')->where('role', 'video-companion-image');
    }
}
