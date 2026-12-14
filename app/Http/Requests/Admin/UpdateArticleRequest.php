<?php

namespace App\Http\Requests\Admin;

use App\Models\ArticleSection;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Base validation for editing an existing Feature/Journal article. Extended
 * per type (see UpdateFeatureArticleRequest / UpdateJournalArticleRequest)
 * so the article type used for the permission check and upload rules can be
 * resolved without a route parameter.
 *
 * The Essentials tab fields are mandatory (the featured image is exempt —
 * the existing one is kept when no replacement is uploaded); the Content
 * tab (sections) and FAQs stay optional. Sections/faqs may additionally
 * carry an 'id' to update in place.
 */
abstract class UpdateArticleRequest extends FormRequest
{
    abstract public function type(): string;

    public function authorize(): bool
    {
        return $this->user()?->can("edit-{$this->type()}") === true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $formats = implode(',', config("media.{$this->type()}.formats"));
        $maxSizeKb = config("media.{$this->type()}.max_size_kb");

        return [
            'save_action' => ['nullable', 'in:draft,submit'],
            'category_id' => ['required', 'integer', 'exists:categories,id'],
            'title' => ['required', 'string', 'max:255'],
            'subtitle' => ['nullable', 'string', 'max:200'],
            // Left empty, it's regenerated from the title; otherwise kept
            // as-is even when the title changes, so the URL stays stable.
            'slug' => [
                'nullable', 'string', 'max:255', 'regex:/^[a-z0-9]+(-[a-z0-9]+)*$/',
                Rule::unique('articles', 'slug')
                    ->where('category_id', (int) $this->input('category_id'))
                    ->ignore($this->route('article')),
            ],
            'introduction' => ['required', 'string'],
            'featured_image' => ['nullable', 'image', "mimes:{$formats}", "max:{$maxSizeKb}"],
            // Optional — shown between the title and the Introduction.
            'hero_image' => ['nullable', 'image', "mimes:{$formats}", "max:{$maxSizeKb}"],
            'remove_hero_image' => ['nullable', 'boolean'],
            // Optional article gallery, shown after the Introduction — like
            // a section's gallery, its total isn't capped, only new uploads
            // per save (see withValidator()).
            'gallery' => ['nullable', 'array'],
            'gallery.*.id' => ['nullable', 'integer', 'exists:media_files,id'],
            'gallery.*.image' => ['nullable', 'image', "mimes:{$formats}", "max:{$maxSizeKb}"],
            'gallery.*.caption' => ['nullable', 'string', 'max:255'],
            'editors_note' => ['required', 'string'],
            'authors_note' => ['required', 'string'],

            'sections' => ['nullable', 'array'],
            'sections.*.id' => ['nullable', 'integer', 'exists:article_sections,id'],
            'sections.*.title' => ['nullable', 'string', 'max:255'],
            'sections.*.subtitle' => ['nullable', 'string', 'max:200'],
            'sections.*.title_level' => ['nullable', Rule::in(array_keys(ArticleSection::HEADING_LEVELS))],
            'sections.*.subtitle_level' => ['nullable', Rule::in(array_keys(ArticleSection::HEADING_LEVELS))],
            'sections.*.media_type' => ['nullable', 'in:image,video,gallery'],
            'sections.*.is_active' => ['nullable', 'boolean'],
            'sections.*.content' => ['nullable', 'string'],
            // Optional booking/visit links, each a label + http(s) URL.
            'sections.*.links' => ['nullable', 'array'],
            'sections.*.links.*.label' => ['nullable', 'string', 'max:60', 'required_with:sections.*.links.*.url'],
            'sections.*.links.*.url' => ['nullable', 'string', 'max:2048', 'url:http,https', 'required_with:sections.*.links.*.label'],
            'sections.*.image_position' => ['nullable', 'in:left,right,center'],
            'sections.*.content_position' => ['nullable', 'in:beside,standalone'],
            'sections.*.image' => ['nullable', 'image', "mimes:{$formats}", "max:{$maxSizeKb}"],
            'sections.*.image_caption' => ['nullable', 'string', 'max:255'],
            'sections.*.remove_image' => ['nullable', 'boolean'],
            'sections.*.youtube_url' => ['nullable', 'url'],
            'sections.*.youtube_position' => ['nullable', 'in:left,right'],
            'sections.*.video_companion_type' => ['nullable', 'in:text,image,none'],
            'sections.*.video_companion_image' => ['nullable', 'image', "mimes:{$formats}", "max:{$maxSizeKb}"],
            'sections.*.video_companion_image_caption' => ['nullable', 'string', 'max:255'],
            'sections.*.remove_video_companion_image' => ['nullable', 'boolean'],

            // A section's total gallery isn't capped — each Gallery Images
            // slot carries its own optional id (update in place), file
            // (new/replacement upload), and caption. What IS capped, in
            // withValidator() below, is how many brand-new slots (no id —
            // not yet saved) a single edit can add at once.
            'sections.*.gallery' => ['nullable', 'array'],
            'sections.*.gallery.*.id' => ['nullable', 'integer', 'exists:media_files,id'],
            'sections.*.gallery.*.image' => ['nullable', 'image', "mimes:{$formats}", "max:{$maxSizeKb}"],
            'sections.*.gallery.*.caption' => ['nullable', 'string', 'max:255'],

            'faqs' => ['nullable', 'array'],
            'faqs.*.id' => ['nullable', 'integer', 'exists:article_faqs,id'],
            'faqs.*.question' => ['nullable', 'string', 'max:255'],
            'faqs.*.answer' => ['nullable', 'string'],

            'meta_title' => ['nullable', 'string', 'max:255'],
            'meta_description' => ['nullable', 'string', 'max:500'],
            'meta_keywords' => ['nullable', 'string', 'max:255'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'slug.regex' => __('The slug may only contain lowercase letters, numbers, and single hyphens between words (e.g. "the-weight-of-rain").'),
        ];
    }

    /**
     * Caps new gallery uploads at 4 per edit (for each section's gallery
     * and the article's own gallery), without limiting a gallery's total
     * size — an already-large gallery just can't grow by more than 4
     * images in a single save.
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            $newArticleGallerySlotCount = collect($this->input('gallery', []))
                ->filter(fn (mixed $slot): bool => is_array($slot) && empty($slot['id']))
                ->count();

            if ($newArticleGallerySlotCount > 4) {
                $validator->errors()->add('gallery', __('You can upload at most 4 new gallery images per edit.'));
            }

            foreach ($this->input('sections', []) as $index => $section) {
                $newSlotCount = collect($section['gallery'] ?? [])
                    ->filter(fn (array $slot): bool => empty($slot['id']))
                    ->count();

                if ($newSlotCount > 4) {
                    $validator->errors()->add(
                        "sections.{$index}.gallery",
                        __('You can upload at most 4 new gallery images per edit.'),
                    );
                }
            }
        });
    }
}
