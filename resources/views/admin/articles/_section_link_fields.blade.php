{{--
    One booking/visit link row (label + URL) within a section's "Booking /
    Visit Links" box. Expects: $sectionIndex, $linkIndex (int|string, use
    '__LINK__' for the blank <template> used by admin-articles.js when
    adding a link), and optional $link (array{label: string, url: string})
    when rendering a saved link on the edit form.
--}}
@php
    $link ??= [];
    $namePrefix = "sections[{$sectionIndex}][links][{$linkIndex}]";
    $oldPrefix = "sections.{$sectionIndex}.links.{$linkIndex}";
@endphp
<div class="row g-2 align-items-start mb-2" data-section-link>
    <div class="col-12 col-md-4">
        <input type="text" name="{{ $namePrefix }}[label]" class="form-control form-control-sm" maxlength="60" placeholder="{{ __('Button text, e.g. Book Now') }}" value="{{ old($oldPrefix.'.label', $link['label'] ?? '') }}">
    </div>
    <div class="col-12 col-md-7">
        <input type="url" name="{{ $namePrefix }}[url]" class="form-control form-control-sm" maxlength="2048" placeholder="https://" value="{{ old($oldPrefix.'.url', $link['url'] ?? '') }}">
    </div>
    <div class="col-12 col-md-1 d-flex justify-content-md-center">
        <button type="button" class="btn btn-sm btn-outline-danger" data-remove-section-link title="{{ __('Remove') }}">
            <i class="bi bi-trash" aria-hidden="true"></i>
        </button>
    </div>
</div>
