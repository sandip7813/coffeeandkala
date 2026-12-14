@extends('layouts.article')

@seo(
    $meta ?? null,
    $article['title'].' — '.$sourceLabel.' — Coffee & Kala',
    \Illuminate\Support\Str::limit($article['excerpt'] ?? 'Read '.$article['title'].' on Coffee & Kala.', 160),
    'Coffee & Kala, '.$sourceLabel.', '.$article['title'],
)

@section('content')
    <div
        @class([
            'article-theme',
            'article-theme--'.$source,
            'features-theme features-theme--'.$category['id'] => $source === 'features',
            'journal-page jc-theme--'.$category['id'] => $source === 'journal',
        ])
    >
        @php $sidebarPosition = $sidebarPosition ?? 'right'; @endphp

        <article class="article-primary">
            <div class="article-band">
                @include('frontend.partials.article.breadcrumb')
                @include('frontend.partials.article.title-mast')
            </div>

            {{-- Optional featured image, between the title and the
                 Introduction. --}}
            @if (filled($article['hero_image'] ?? null))
                <div class="article-band">
                    <figure class="article-hero-media">
                        <a href="{{ $article['hero_image'] }}" data-fancybox="article-hero">
                            <img src="{{ $article['hero_image'] }}" alt="{{ $article['title'] }}">
                        </a>
                    </figure>
                </div>
            @endif

            {{-- Introduction, paired with the article's introduction image —
                 above and outside the sidebar row, so the sidebar (Explore
                 the Sections / Recently Published) sits below this section
                 rather than beside it. --}}
            <div class="article-band">
                <div class="article-intro-card">
                    <div class="article-editors-note-header">
                        <p class="article-editors-note-label">Introduction</p>
                    </div>

                    <div class="article-intro-row">
                        <div class="article-intro-row-text">
                            @include('frontend.partials.article.intro')
                        </div>

                        <figure class="article-featured-media">
                            <span class="article-featured-media-accent" aria-hidden="true"></span>
                            <a href="{{ $article['image'] }}" data-fancybox="article-featured">
                                <img src="{{ $article['image'] }}" alt="{{ $article['title'] }}" loading="lazy">
                            </a>
                        </figure>
                    </div>
                </div>
            </div>

            {{-- Optional article gallery — after the Introduction, before
                 the Table of Contents/Editor's Note. Same thumbnail grid as
                 a section's gallery. Fewer images show larger (1 → 60% of the
                 screen, 2 and 3 a step down each); 4 or more keep the
                 regular thumbnail size. The larger tiles use the large copy,
                 since the thumbnail would look soft at that size. --}}
            @if (! empty($content['gallery']))
                @php
                    $galleryCount = count($content['gallery']);
                    $galleryUsesLargeImages = $galleryCount < 4;
                @endphp
                <div class="article-band">
                    <div @class(['article-section-gallery', 'article-gallery', 'article-gallery--count-'.$galleryCount => $galleryUsesLargeImages]) aria-label="Image gallery">
                        @foreach ($content['gallery'] as $galleryImage)
                            <a href="{{ $galleryImage['image'] }}" data-fancybox="article-gallery" data-caption="{{ $galleryImage['caption'] }}" class="article-section-gallery-item">
                                <img src="{{ $galleryUsesLargeImages ? $galleryImage['image'] : $galleryImage['thumb'] }}" alt="" loading="lazy">
                            </a>
                        @endforeach
                    </div>
                </div>
            @endif

            {{-- Two real grid columns: column 1 carries the Table of
                 Contents and Editor's Note, left aligned. Column 2 is the
                 Explore the Sections / Recently Published panel, and can
                 sit on either side per category. --}}
            <div @class(['article-upper', 'article-upper--sidebar-left' => $sidebarPosition === 'left'])>
                <div class="article-upper-main">
                    @include('frontend.partials.article.toc')
                    @include('frontend.partials.article.editors-note')
                </div>

                <aside class="article-sidebar" aria-label="More from Coffee & Kala">
                    @include('frontend.partials.article.sidebar')
                </aside>
            </div>

            {{-- Lower section: a single full-width, left-aligned column —
                 Words & Images, FAQ, Author's Note. --}}
            <div class="article-band article-lower">
                <div class="article-sections">
                    @foreach ($content['sections'] as $section)
                        @include('frontend.partials.article.section', ['section' => $section])
                    @endforeach
                </div>

                @if (! empty($content['faq']))
                    @include('frontend.partials.article.faq')
                @endif
                @include('frontend.partials.article.authors-note')
                @include('frontend.partials.article.footer-crosslinks')
            </div>
        </article>
    </div>
@endsection
