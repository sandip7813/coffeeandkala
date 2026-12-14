// Powers the Features/Journals article form:
//  - AJAX validation + submission (no full-page reload, ever — errors are
//    rendered inline. Saving an existing article, or "Save as Draft" on Add
//    Article, stays on the same page and tab, with the form re-rendered in
//    place as an edit form; only Publish/Submit on Add Article navigates
//    back to the list).
//  - a loading overlay while the request is in flight.
//  - the repeatable "Content" sections and "FAQs": adding/removing blocks
//    from the <template> tags (with a slow, smooth slide-down entrance and
//    a removal confirmation), and the media-type toggle (Image / YouTube
//    Video / Gallery Images — mutually exclusive; Content is common to all
//    three).
//  - client-side upload validation (format/size/count) and a Quill editor
//    on each section's Content field, plus Introduction/Editor's Note/
//    Author's Note on the Essentials tab.
//  - drag-and-drop section reordering (edit form only) via its drag handle,
//    saved instantly.
//  - a "clear" button beside every image file field, shown once a valid
//    image is picked, which empties the field after a confirmation.
//  - a "Button" tool on each section's Content editor, turning text into a
//    call-to-action button link that opens in a new tab.
//  - a "Highlight box" tool on each section's Content editor, setting lines
//    apart in a tinted box for supplementary information.
//  - a "Source" tool on every editor, switching it to an editable view of
//    its HTML and back.

import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import Swal from 'sweetalert2';
import { Tab } from 'bootstrap';
import Sortable from 'sortablejs';

const swalButtonClasses = {
    popup: 'swal2-adminlte',
    actions: 'gap-2',
    confirmButton: 'btn btn-primary px-3',
    cancelButton: 'btn btn-outline-secondary px-3',
};

// --- Repeatable block helpers -----------------------------------------------

function nextIndex(container, selector) {
    return container.querySelectorAll(selector).length;
}

function renumber(container, blockSelector, numberSelector) {
    container.querySelectorAll(blockSelector).forEach((block, position) => {
        const label = block.querySelector(numberSelector);
        if (label) {
            label.textContent = String(position + 1);
        }
    });
}

/**
 * A real slide-down: animates max-height from 0 to the block's natural
 * height (plus opacity), then clears the inline styles so the block behaves
 * normally afterwards (e.g. if its own content later changes height).
 */
function slideIn(block) {
    block.style.overflow = 'hidden';
    block.style.maxHeight = '0px';
    block.style.opacity = '0';
    block.style.transition = 'none';

    // Force a reflow so the browser registers the collapsed state before
    // the transition to the measured height begins.
    void block.offsetHeight;

    const targetHeight = block.scrollHeight;

    block.style.transition = 'max-height .5s ease, opacity .5s ease';
    block.style.maxHeight = `${targetHeight}px`;
    block.style.opacity = '1';

    block.addEventListener('transitionend', function onEnd(event) {
        if (event.propertyName !== 'max-height') {
            return;
        }
        block.style.maxHeight = '';
        block.style.overflow = '';
        block.style.transition = '';
        block.removeEventListener('transitionend', onEnd);
    });
}

async function confirmRemoval(itemLabel) {
    const result = await Swal.fire({
        title: `Remove this ${itemLabel}?`,
        text: 'Any content already entered in it will be discarded.',
        icon: 'warning',
        showCancelButton: true,
        focusCancel: true,
        reverseButtons: true,
        confirmButtonText: 'Yes, remove it',
        cancelButtonText: 'Cancel',
        buttonsStyling: false,
        customClass: { ...swalButtonClasses, confirmButton: 'btn btn-danger px-3' },
    });

    return result.isConfirmed;
}

// --- Quill --------------------------------------------------------------

// A "button link" — a link styled as a call-to-action button on the
// frontend, always opening in a new tab. Its URL is sanitised exactly like
// Quill's own links, but it's a separate inline format (not a Link
// subclass) so Snow's link tooltip never pops up over it. Inside the
// editor it's told apart by its class; the frontend strips every class
// from admin content (see HtmlSanitizer), so it also carries
// data-content-button, which survives and is what the frontend styles
// (article.css).
const Inline = Quill.import('blots/inline');
const Link = Quill.import('formats/link');

class ButtonLink extends Inline {
    static blotName = 'buttonLink';
    static tagName = 'A';
    static className = 'ql-button-link';

    static create(value) {
        const node = super.create(value);
        node.setAttribute('href', Link.sanitize(value));
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
        node.setAttribute('data-content-button', '');
        return node;
    }

    static formats(domNode) {
        return domNode.getAttribute('href');
    }

    format(name, value) {
        if (name === this.statics.blotName && value) {
            this.domNode.setAttribute('href', Link.sanitize(value));
        } else {
            super.format(name, value);
        }
    }
}

Quill.register(ButtonLink, true);

// The toolbar icon for it: a rounded button with a ↗ ("opens in a new
// tab"), drawn in Quill's own line style.
Quill.import('ui/icons').buttonLink =
    '<svg viewBox="0 0 18 18"><rect class="ql-stroke" style="stroke-width:1.5" x="1.5" y="5" width="15" height="8" rx="4"></rect><line class="ql-stroke" x1="5" x2="8.5" y1="9" y2="9"></line><polyline class="ql-stroke" style="stroke-width:1.5" points="11 7.25 13.25 7.25 13.25 9.5"></polyline><line class="ql-stroke" style="stroke-width:1.5" x1="10.75" x2="13.25" y1="10.25" y2="7.25"></line></svg>';

// A "highlight box" — one or more lines set apart from the main text in a
// tinted box, for supplementary information. Built like Quill's own lists:
// each line is a block (a <p data-highlight>) and Quill wraps consecutive
// highlighted lines in one container (a <div data-highlight-box>), so a box
// can hold several paragraphs with any inline formatting. Classes tell them
// apart inside the editor; the data- attributes survive the frontend's
// class stripping (HtmlSanitizer) and are what article.css styles.
const Block = Quill.import('blots/block');
const Container = Quill.import('blots/container');

class HighlightBox extends Container {
    static blotName = 'highlight-box';
    static tagName = 'DIV';
    static className = 'ql-highlight-box';

    static create(value) {
        const node = super.create(value);
        node.setAttribute('data-highlight-box', '');
        return node;
    }
}

class HighlightLine extends Block {
    static blotName = 'highlight';
    static tagName = 'P';
    static className = 'ql-highlight-line';

    static create() {
        const node = super.create();
        node.setAttribute('data-highlight', '');
        return node;
    }

    static formats(domNode) {
        return domNode.hasAttribute('data-highlight') ? true : undefined;
    }

    static register() {
        Quill.register(HighlightBox);
    }
}

HighlightBox.allowedChildren = [HighlightLine];
HighlightLine.requiredContainer = HighlightBox;

Quill.register(HighlightLine, true);

// The toolbar icon for it: a framed card with a side bar and lines of
// text — like the box itself — drawn in Quill's own line style.
Quill.import('ui/icons').highlight =
    '<svg viewBox="0 0 18 18"><rect class="ql-stroke" style="stroke-width:1.5" x="2.5" y="3.5" width="13" height="11" rx="2"></rect><line class="ql-stroke" x1="5.5" x2="5.5" y1="6.5" y2="11.5"></line><line class="ql-stroke" x1="8.5" x2="12.5" y1="7" y2="7"></line><line class="ql-stroke" x1="8.5" x2="11" y1="11" y2="11"></line></svg>';

/**
 * Toolbar handler for the Highlight box tool — a plain toggle, like the
 * list buttons: the selected lines (or the cursor's line) go into a box,
 * or come back out when they're already in one.
 */
function handleHighlightTool() {
    const quill = this.quill;
    const range = quill.getSelection(true);
    const isHighlighted = Boolean(quill.getFormat(range).highlight);

    quill.formatLine(range.index, range.length, 'highlight', !isHighlighted, 'user');
}

// Like leaving a list: Enter on an empty line at the end of a box takes
// that line back out of the box, so writing can carry on below it.
const HIGHLIGHT_KEYBOARD_BINDINGS = {
    'highlight empty enter': {
        key: 'Enter',
        collapsed: true,
        format: ['highlight'],
        empty: true,
        handler(range) {
            this.quill.formatLine(range.index, 1, 'highlight', false, 'user');
            return false;
        },
    },
};

// Quill's default Snow toolbar, plus the Button tool for Content editors.
const DEFAULT_TOOLBAR = [
    [{ header: ['1', '2', '3', false] }],
    ['bold', 'italic', 'underline', 'link'],
    [{ list: 'ordered' }, { list: 'bullet' }],
    ['clean'],
    ['source'],
];

const CONTENT_TOOLBAR = [...DEFAULT_TOOLBAR.slice(0, 3), ['buttonLink', 'highlight'], ['clean'], ['source']];

// --- Source (HTML) view ------------------------------------------------------
// Every editor's "Source" tool swaps it for a plain textarea showing its
// HTML, and back. What's typed there is fed straight back through Quill
// (as it would be on paste) rather than saved as-is — so the field always
// holds the same clean markup the editor itself produces, and anything
// Quill has no format for (tables, inline styles, scripts…) is dropped
// rather than reaching the page.

// The toolbar icon for it: "</>", drawn in Quill's own line style.
Quill.import('ui/icons').source =
    '<svg viewBox="0 0 18 18"><polyline class="ql-stroke" style="stroke-width:1.5" points="5.5 5 2 9 5.5 13"></polyline><polyline class="ql-stroke" style="stroke-width:1.5" points="12.5 5 16 9 12.5 13"></polyline><line class="ql-stroke" style="stroke-width:1.5" x1="10.25" x2="7.75" y1="4" y2="14"></line></svg>';

/**
 * The editor's HTML, one block per line so it's readable in the Source
 * view (Quill itself writes it all on one line).
 */
function readableHtml(html) {
    if (html === '<p><br></p>') {
        return '';
    }

    return html
        .replace(/(<\/(?:p|h[1-6]|li|ol|ul|div|blockquote|pre)>)/g, '$1\n')
        .replace(/(<(?:ol|ul|div)\b[^>]*>)/g, '$1\n')
        .trim();
}

/**
 * Toolbar handler for the Source tool: opens the HTML view, or — when it's
 * already open — closes it, back to the normal editor.
 */
function handleSourceTool() {
    const quill = this.quill;
    const toolbar = this.container;
    const editorContainer = quill.container;
    const sourceButton = toolbar.querySelector('.ql-source');

    if (quill.sourceTextarea) {
        quill.sourceTextarea.remove();
        quill.sourceTextarea = null;
        editorContainer.style.display = '';
        toolbar.classList.remove('ql-source-mode');
        sourceButton?.classList.remove('ql-active');
        quill.focus();
        return;
    }

    const textarea = document.createElement('textarea');
    textarea.className = 'form-control ql-source-editor';
    textarea.spellcheck = false;
    textarea.setAttribute('aria-label', 'HTML source');
    textarea.value = readableHtml(quill.root.innerHTML);
    textarea.style.minHeight = `${Math.max(editorContainer.offsetHeight, 150)}px`;

    // Typing here updates the editor as you go (silently converted through
    // Quill), so a save or preview straight from the Source view still
    // sends the latest content.
    textarea.addEventListener('input', () => {
        quill.updatingFromSource = true;
        quill.setContents(quill.clipboard.convert({ html: textarea.value }), 'user');
        quill.updatingFromSource = false;
    });

    editorContainer.after(textarea);
    editorContainer.style.display = 'none';
    toolbar.classList.add('ql-source-mode');
    sourceButton?.classList.add('ql-active');
    quill.sourceTextarea = textarea;
    textarea.focus();
}

function escapeAttribute(value) {
    return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

/**
 * Asks for the button's text and link. Resolves to {text, url}, to
 * {remove: true} when an existing button is being turned back into plain
 * text, or to null when cancelled.
 */
async function promptButtonLink({ text = '', url = '', isExisting = false } = {}) {
    const result = await Swal.fire({
        title: isExisting ? 'Edit button' : 'Add a button',
        html: `
            <div class="text-start">
                <label for="buttonLinkText" class="form-label">Button text</label>
                <input id="buttonLinkText" class="form-control mb-3" maxlength="80" value="${escapeAttribute(text)}" placeholder="e.g. Book a table">
                <label for="buttonLinkUrl" class="form-label">Link</label>
                <input id="buttonLinkUrl" type="url" class="form-control" value="${escapeAttribute(url)}" placeholder="https://example.com">
                <p class="form-text mb-0">Opens in a new tab.</p>
            </div>`,
        showCancelButton: true,
        showDenyButton: isExisting,
        reverseButtons: true,
        confirmButtonText: isExisting ? 'Update button' : 'Add button',
        denyButtonText: 'Remove button',
        cancelButtonText: 'Cancel',
        buttonsStyling: false,
        customClass: { ...swalButtonClasses, denyButton: 'btn btn-outline-danger px-3' },
        focusConfirm: false,
        didOpen: () => document.getElementById(text ? 'buttonLinkUrl' : 'buttonLinkText')?.focus(),
        preConfirm: () => {
            const buttonText = document.getElementById('buttonLinkText').value.trim();
            const buttonUrl = document.getElementById('buttonLinkUrl').value.trim();

            if (!buttonText) {
                Swal.showValidationMessage('Enter the button text.');
                return false;
            }

            if (!/^(https?:\/\/\S+|mailto:\S+|tel:\S+)$/i.test(buttonUrl)) {
                Swal.showValidationMessage('Enter a full link starting with https:// (or mailto:/tel:).');
                return false;
            }

            return { text: buttonText, url: buttonUrl };
        },
    });

    if (result.isDenied) {
        return { remove: true };
    }

    return result.isConfirmed ? result.value : null;
}

/**
 * Toolbar handler for the Button tool. With text selected, that text
 * becomes the button; with just a cursor, the button text is typed into
 * the dialog. With the cursor in an existing button, it edits (or removes)
 * that whole button.
 */
async function handleButtonLinkTool() {
    const quill = this.quill;
    const range = quill.getSelection(true);

    let index = range.index;
    let length = range.length;
    let url = '';

    const [existing, offset] = quill.scroll.descendant((blot) => blot instanceof ButtonLink, range.index);
    if (existing) {
        index = range.index - offset;
        length = existing.length();
        url = existing.domNode.getAttribute('href') ?? '';
    }

    const choice = await promptButtonLink({
        text: length > 0 ? quill.getText(index, length).trim() : '',
        url,
        isExisting: Boolean(existing),
    });

    if (!choice) {
        quill.setSelection(range, 'silent');
        return;
    }

    if (choice.remove) {
        quill.formatText(index, length, 'buttonLink', false, 'user');
        quill.setSelection(index + length, 0, 'user');
        return;
    }

    if (length > 0) {
        quill.deleteText(index, length, 'user');
    }
    quill.insertText(index, choice.text, { buttonLink: choice.url }, 'user');
    quill.setSelection(index + choice.text.length, 0, 'user');
    // Text typed straight after the button shouldn't become part of it.
    quill.format('buttonLink', false, 'user');
}

/**
 * Mounts Quill on a single editor element, syncing its HTML into the
 * paired hidden textarea (the pair shares an immediate parent — see
 * Introduction/Editor's Note/Author's Note on the Essentials tab, and each
 * section's Content field). A no-op if already mounted, or no pair is
 * found.
 */
function initQuillEditor(editorEl) {
    const input = editorEl.parentElement?.querySelector('[data-quill-input]');

    if (!input || editorEl.dataset.quillReady) {
        return;
    }

    editorEl.dataset.quillReady = '1';

    // Only a section's Content editor offers the Button and Highlight box
    // tools.
    const isContentEditor = (editorEl.dataset.quillTarget ?? '').startsWith('sections[');

    const quill = new Quill(editorEl, {
        theme: 'snow',
        placeholder: '',
        modules: isContentEditor
            ? {
                toolbar: {
                    container: CONTENT_TOOLBAR,
                    handlers: { buttonLink: handleButtonLinkTool, highlight: handleHighlightTool, source: handleSourceTool },
                },
                keyboard: { bindings: HIGHLIGHT_KEYBOARD_BINDINGS },
            }
            : { toolbar: { container: DEFAULT_TOOLBAR, handlers: { source: handleSourceTool } } },
    });

    const toolbar = quill.getModule('toolbar').container;
    toolbar.querySelector('.ql-source')?.setAttribute('title', 'Source (edit the HTML)');
    if (isContentEditor) {
        toolbar.querySelector('.ql-buttonLink')?.setAttribute('title', 'Button (link, opens in a new tab)');
        toolbar.querySelector('.ql-highlight')?.setAttribute('title', 'Highlight box (supplementary information)');
    }

    // Kept for the media-type switch guard (below) to blank the editor when
    // a section's media-type choice is abandoned with content still in it.
    editorEl.quillInstance = quill;

    quill.on('text-change', () => {
        input.value = quill.root.innerHTML === '<p><br></p>' ? '' : quill.root.innerHTML;

        // Content changed some other way while the Source view is open
        // (e.g. a section's media-type switch clearing it) — keep the HTML
        // view in step.
        if (quill.sourceTextarea && !quill.updatingFromSource) {
            quill.sourceTextarea.value = readableHtml(quill.root.innerHTML);
        }
    });
}

/**
 * Mounts every Quill editor found within $root — one section block has one
 * (its Content field); the Essentials tab has three (Introduction, Editor's
 * Note, Author's Note).
 */
function wireQuillEditor(root) {
    root.querySelectorAll('[data-quill-target]').forEach(initQuillEditor);
}

// --- Upload validation -----------------------------------------------------

function formatSize(bytes) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function validateImageInput(input) {
    // The clear-file button wraps the input in its own input group, so the
    // error message is a sibling of that group rather than of the input.
    const errorEl = (input.closest('[data-file-clear-group]')?.parentElement ?? input.parentElement).querySelector('[data-image-error]');
    const maxKb = Number(input.dataset.maxKb || 0);
    const formats = (input.dataset.formats || '').split(',').filter(Boolean);
    const file = input.files && input.files[0];

    if (!errorEl) {
        return;
    }

    if (!file) {
        errorEl.classList.add('d-none');
        errorEl.textContent = '';
        return;
    }

    const extension = file.name.split('.').pop().toLowerCase();
    const tooBig = maxKb > 0 && file.size > maxKb * 1024;
    const wrongFormat = formats.length > 0 && !formats.includes(extension);

    if (tooBig || wrongFormat) {
        errorEl.textContent = wrongFormat
            ? `"${file.name}" isn't an accepted format (${formats.join(', ').toUpperCase()}).`
            : `"${file.name}" is ${formatSize(file.size)}, over the ${(maxKb / 1024).toFixed(1)} MB limit.`;
        errorEl.classList.remove('d-none');
        input.value = '';
    } else {
        errorEl.classList.add('d-none');
        errorEl.textContent = '';
    }
}

// --- Clear a picked image -------------------------------------------------
// A browser file field has no way to un-pick a file, so once a valid image
// is picked (validateImageInput has already emptied an invalid one by the
// time this runs), a small "clear" button appears beside the field. It asks
// for confirmation, then empties the field — only the picked file; an image
// already saved on the article is untouched. Delegated on the document, so
// it covers fields added later (sections, gallery slots) and the form
// re-rendered after an AJAX save, with no per-field wiring.

const FILE_FIELD_SELECTOR = '[data-ajax-form] input[type="file"]';

/**
 * Shows the clear button when the field holds a file, removes it when it
 * doesn't. On first use the field is wrapped in a Bootstrap input group so
 * the button sits flush on its right — the button is removed (not just
 * hidden) when empty, so the field keeps its normal rounded corners.
 */
function syncFileClearButton(input) {
    const hasFile = Boolean(input.files && input.files.length > 0);
    let group = input.closest('[data-file-clear-group]');

    if (!hasFile) {
        group?.querySelector('[data-clear-file]')?.remove();
        return;
    }

    if (!group) {
        group = document.createElement('div');
        group.className = input.classList.contains('form-control-sm') ? 'input-group input-group-sm' : 'input-group';
        group.dataset.fileClearGroup = '';
        // Spacing on the field (e.g. mb-2) belongs on the group now.
        if (input.classList.contains('mb-2')) {
            input.classList.remove('mb-2');
            group.classList.add('mb-2');
        }
        input.before(group);
        group.appendChild(input);
    }

    if (!group.querySelector('[data-clear-file]')) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-outline-danger';
        button.title = 'Clear the selected image';
        button.setAttribute('aria-label', 'Clear the selected image');
        button.dataset.clearFile = '';
        button.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';
        group.appendChild(button);
    }
}

async function confirmClearFile(fileName) {
    const result = await Swal.fire({
        title: 'Clear the selected image?',
        text: `"${fileName}" will be removed from this field. Any image already saved is not affected.`,
        icon: 'warning',
        showCancelButton: true,
        focusCancel: true,
        reverseButtons: true,
        confirmButtonText: 'Yes, clear it',
        cancelButtonText: 'Cancel',
        buttonsStyling: false,
        customClass: { ...swalButtonClasses, confirmButton: 'btn btn-danger px-3' },
    });

    return result.isConfirmed;
}

function wireFileClearButtons() {
    document.addEventListener('change', (event) => {
        if (event.target instanceof HTMLInputElement && event.target.matches(FILE_FIELD_SELECTOR)) {
            syncFileClearButton(event.target);
        }
    });

    document.addEventListener('click', async (event) => {
        const button = event.target instanceof Element ? event.target.closest('[data-clear-file]') : null;
        const input = button?.closest('[data-file-clear-group]')?.querySelector('input[type="file"]');

        if (!input || !input.files || input.files.length === 0) {
            return;
        }

        if (!(await confirmClearFile(input.files[0].name))) {
            return;
        }

        input.value = '';
        // Lets validateImageInput clear any message and removes the button.
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

// --- Gallery Images: repeatable file+caption slots --------------------------
// A section's total gallery isn't capped — only how many brand-new slots
// (no data-gallery-slot-id-field, i.e. not yet saved) can be added in a
// single edit: at most 4, matching UpdateArticleRequest's server-side check.

function galleryAddButtonFor(gallerySlots) {
    return gallerySlots.parentElement?.querySelector('[data-add-gallery-slot]') ?? null;
}

function isNewGallerySlot(slot) {
    return !slot.querySelector('[data-gallery-slot-id-field]');
}

function updateGalleryAddButtonState(gallerySlots) {
    const addButton = galleryAddButtonFor(gallerySlots);
    if (!addButton) {
        return;
    }
    const newSlotCount = Array.from(gallerySlots.querySelectorAll('[data-gallery-slot]')).filter(isNewGallerySlot).length;
    addButton.disabled = newSlotCount >= 4;
}

function wireGallerySlot(slot, gallerySlots) {
    const imageInput = slot.querySelector('[data-image-input]');
    if (imageInput) {
        imageInput.addEventListener('change', () => validateImageInput(imageInput));
    }

    const removeButton = slot.querySelector('[data-remove-gallery-slot]');
    if (removeButton) {
        removeButton.addEventListener('click', async () => {
            if (!(await confirmRemoval('image'))) {
                return;
            }
            slot.remove();
            updateGalleryAddButtonState(gallerySlots);
        });
    }
}

/**
 * Wires one section's Gallery Images block: each image is its own slot
 * (file input + caption input), added via the same slide-down "Add Image"
 * pattern as sections/FAQs — so every image can carry a distinct caption
 * instead of being one flat multi-file upload. Up to 4 *new* slots can be
 * added per edit; the section's total gallery size isn't capped.
 */
function wireGalleryBlock(block) {
    const gallerySlots = block.querySelector('[data-gallery-slots]');
    const template = block.querySelector('template[data-gallery-slot-template]');
    const addButton = block.querySelector('[data-add-gallery-slot]');

    if (!gallerySlots) {
        return;
    }

    gallerySlots.querySelectorAll('[data-gallery-slot]').forEach((slot) => wireGallerySlot(slot, gallerySlots));
    updateGalleryAddButtonState(gallerySlots);

    if (addButton && template) {
        addButton.addEventListener('click', () => {
            const newSlotCount = Array.from(gallerySlots.querySelectorAll('[data-gallery-slot]')).filter(isNewGallerySlot).length;
            if (newSlotCount >= 4) {
                return;
            }
            // The slot's own index just needs to be unique within this
            // section's gallery array — total slot count works for that,
            // independent of the new-slot cap enforced above.
            const index = gallerySlots.querySelectorAll('[data-gallery-slot]').length;
            const html = template.innerHTML.replaceAll('__SLOT__', String(index));
            const wrapper = document.createElement('div');
            wrapper.innerHTML = html.trim();
            const slot = wrapper.firstElementChild;
            gallerySlots.appendChild(slot);
            wireGallerySlot(slot, gallerySlots);
            slideIn(slot);
            updateGalleryAddButtonState(gallerySlots);
        });
    }
}

// --- Booking / Visit Links: repeatable label+URL rows per section ----------

function wireSectionLinkRow(row) {
    row.querySelector('[data-remove-section-link]')?.addEventListener('click', async () => {
        if (!(await confirmRemoval('link'))) {
            return;
        }
        row.remove();
    });
}

/**
 * Wires one section's "Booking / Visit Links" box: rows are added from its
 * <template> (same slide-down as gallery slots), as many as needed, and
 * each can be removed after a confirmation.
 */
function wireSectionLinksBlock(block) {
    const rows = block.querySelector('[data-section-link-rows]');
    const template = block.querySelector('template[data-section-link-template]');
    const addButton = block.querySelector('[data-add-section-link]');

    if (!rows) {
        return;
    }

    rows.querySelectorAll('[data-section-link]').forEach((row) => wireSectionLinkRow(row));

    addButton?.addEventListener('click', () => {
        if (!template) {
            return;
        }
        // Any index unused within this section works — the row count only
        // grows between removals, so use the highest existing index + 1.
        const usedIndexes = Array.from(rows.querySelectorAll('[name$="[label]"]'))
            .map((input) => Number(input.name.match(/\[links\]\[(\d+)\]/)?.[1] ?? -1));
        const index = usedIndexes.length ? Math.max(...usedIndexes) + 1 : 0;

        const wrapper = document.createElement('div');
        wrapper.innerHTML = template.innerHTML.replaceAll('__LINK__', String(index)).trim();
        const row = wrapper.firstElementChild;
        rows.appendChild(row);
        wireSectionLinkRow(row);
        slideIn(row);
        row.querySelector('input')?.focus();
    });
}

// --- Media-type toggle (Image / Video / Gallery) ----------------------------

function wireMediaTypeToggle(block) {
    const blocks = {
        image: block.querySelector('[data-media-block="image"]'),
        video: block.querySelector('[data-media-block="video"]'),
        gallery: block.querySelector('[data-media-block="gallery"]'),
    };
    const options = block.querySelectorAll('[data-media-type-option]');

    // Content is common to every media type (including Gallery Images) —
    // only the media-specific blocks above it toggle.
    options.forEach((option) => {
        option.addEventListener('change', () => {
            if (!option.checked) {
                return;
            }
            Object.entries(blocks).forEach(([type, el]) => {
                if (el) {
                    el.style.display = option.value === type ? '' : 'none';
                }
            });
        });
    });
}

async function confirmSectionStatusChange(activating) {
    const result = await Swal.fire({
        title: activating ? 'Activate this section?' : 'Deactivate this section?',
        text: activating
            ? 'It will become visible on the site frontend.'
            : 'It will be hidden from the site frontend.',
        icon: 'warning',
        showCancelButton: true,
        focusCancel: true,
        reverseButtons: true,
        confirmButtonText: activating ? 'Yes, activate it' : 'Yes, deactivate it',
        cancelButtonText: 'Cancel',
        buttonsStyling: false,
        customClass: { ...swalButtonClasses, confirmButton: activating ? 'btn btn-primary px-3' : 'btn btn-danger px-3' },
    });

    return result.isConfirmed;
}

/**
 * Wires the per-section Active/Inactive switch (edit form only). Always
 * confirms via SweetAlert before applying a change. A section that already
 * exists in the database (data-status-url present) saves the flip instantly
 * via its own PUT request; a section only just added in this edit session
 * (no id yet) just updates the checkbox/card styling locally, saved along
 * with the rest of the form on submit.
 */
function wireSectionActiveToggle(block) {
    const toggle = block.querySelector('[data-section-active-toggle]');

    if (!toggle) {
        return;
    }

    toggle.addEventListener('click', async (event) => {
        // A checkbox's `checked` has already flipped to its new value by
        // the time 'click' fires (the browser's activation behavior runs
        // before dispatch) — preventDefault() below reverts it back to the
        // pre-click value, but that happens *after* this handler returns,
        // so `toggle.checked` here already IS the intended new state.
        const activating = toggle.checked;

        event.preventDefault();

        if (!(await confirmSectionStatusChange(activating))) {
            return;
        }

        const statusUrl = toggle.dataset.statusUrl;

        if (!statusUrl) {
            toggle.checked = activating;
            block.classList.toggle('article-section--inactive', !activating);
            await alertSuccess(activating ? 'Section activated.' : 'Section deactivated.');
            return;
        }

        toggle.disabled = true;
        showFormLoader(activating ? 'Activating section…' : 'Deactivating section…');

        try {
            const response = await fetch(statusUrl, {
                method: 'PUT',
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.content ?? '',
                },
            });

            if (!response.ok) {
                throw new Error('Request failed');
            }

            const data = await response.json();
            toggle.checked = data.is_active;
            block.classList.toggle('article-section--inactive', !data.is_active);
            hideFormLoader();
            await alertSuccess(data.is_active ? 'Section activated.' : 'Section deactivated.');
        } catch {
            hideFormLoader();
            await alertError('Error', 'Could not update this section\'s status. Please try again.');
        } finally {
            toggle.disabled = false;
        }
    });
}

async function confirmHomeSectionChange(activating, sectionLabel) {
    const result = await Swal.fire({
        title: activating ? `Add to "${sectionLabel}"?` : `Remove from "${sectionLabel}"?`,
        text: activating
            ? 'It will appear in this homepage carousel.'
            : 'It will no longer appear in this homepage carousel.',
        icon: 'warning',
        showCancelButton: true,
        focusCancel: true,
        reverseButtons: true,
        confirmButtonText: activating ? 'Yes, add it' : 'Yes, remove it',
        cancelButtonText: 'Cancel',
        buttonsStyling: false,
        customClass: { ...swalButtonClasses, confirmButton: activating ? 'btn btn-primary px-3' : 'btn btn-danger px-3' },
    });

    return result.isConfirmed;
}

/**
 * Home Page Sections tab (edit form only): each switch instantly adds/
 * removes this article from that homepage carousel. Always confirms via
 * SweetAlert first, same as the section Active/Inactive switch.
 */
function wireHomeSectionToggles() {
    document.querySelectorAll('[data-home-section-toggle]').forEach((toggle) => {
        toggle.addEventListener('click', async (event) => {
            const activating = toggle.checked;

            event.preventDefault();

            if (!(await confirmHomeSectionChange(activating, toggle.dataset.sectionLabel ?? 'this section'))) {
                return;
            }

            const toggleUrl = toggle.dataset.toggleUrl;

            if (!toggleUrl) {
                return;
            }

            toggle.disabled = true;

            try {
                const response = await fetch(toggleUrl, {
                    method: 'PUT',
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.content ?? '',
                    },
                });

                if (!response.ok) {
                    throw new Error('Request failed');
                }

                const data = await response.json();
                toggle.checked = data.active;
                await alertSuccess(data.active ? 'Added to homepage section.' : 'Removed from homepage section.');
            } catch {
                toggle.checked = !activating;
                await alertError('Error', 'Could not update this homepage section. Please try again.');
            } finally {
                toggle.disabled = false;
            }
        });
    });
}

function wireSectionBlock(block) {
    const imagePosition = block.querySelector('[data-image-position]');
    const contentPositionWrap = block.querySelector('[data-content-position-wrap]');
    const videoCompanionType = block.querySelector('[data-video-companion-type]');
    const videoCompanionImageWrap = block.querySelector('[data-video-companion-image-wrap]');
    const removeButton = block.querySelector('[data-remove-section]');

    if (imagePosition && contentPositionWrap) {
        const toggle = () => {
            contentPositionWrap.style.display = ['left', 'right'].includes(imagePosition.value) ? '' : 'none';
        };
        imagePosition.addEventListener('change', toggle);
        toggle();
    }

    if (videoCompanionType && videoCompanionImageWrap) {
        const toggle = () => {
            videoCompanionImageWrap.style.display = videoCompanionType.value === 'image' ? '' : 'none';
        };
        videoCompanionType.addEventListener('change', toggle);
        toggle();
    }

    wireMediaTypeToggle(block);
    wireMediaTypeGuard(block);
    wireGalleryBlock(block);
    wireSectionActiveToggle(block);
    block.querySelectorAll('[data-section-links]').forEach(wireSectionLinksBlock);

    // Section Image / Video Companion Image single-file inputs (the
    // gallery's own per-slot inputs are wired inside wireGalleryBlock).
    ['[data-media-block="image"] [data-image-input]', '[data-media-block="video"] [data-image-input]'].forEach((selector) => {
        const input = block.querySelector(selector);
        if (input) {
            input.addEventListener('change', () => validateImageInput(input));
        }
    });

    if (removeButton) {
        removeButton.addEventListener('click', async () => {
            if (await confirmRemoval('section')) {
                block.remove();
                renumber(document.getElementById('article-sections'), '.article-section', '[data-section-number]');
            }
        });
    }

    wireQuillEditor(block);
}

// --- Section reordering (drag handle, instant save) -------------------------

// Only these id prefixes embed a section index (gallery-slot ids like
// "remove-gallery-42" embed a MediaFile id instead and must never match
// here, which is why this is an explicit list rather than a "ends in
// digits" pattern).
const SECTION_INDEXED_ID_PREFIXES = [
    'media-image-', 'media-video-', 'media-gallery-', 'section-active-',
    'remove-image-', 'remove-video-companion-image-', 'section-body-',
];

/**
 * After a drag reorders the section cards, every field inside them is still
 * named/id'd for its OLD position (sections[2][title], "section-active-2",
 * …) — this rewrites all of that to match the new DOM order, recursing into
 * each section's gallery slots (sections[2][gallery][1][...]) so only the
 * outer section index changes there, not the slot index.
 */
function renumberSectionAttributes(container) {
    container.querySelectorAll(':scope > .article-section').forEach((block, newIndex) => {
        block.querySelectorAll('[name^="sections["]').forEach((el) => {
            el.name = el.name.replace(/^sections\[\d+\]/, `sections[${newIndex}]`);
        });

        block.querySelectorAll('[data-quill-target^="sections["]').forEach((el) => {
            el.dataset.quillTarget = el.dataset.quillTarget.replace(/^sections\[\d+\]/, `sections[${newIndex}]`);
        });

        SECTION_INDEXED_ID_PREFIXES.forEach((prefix) => {
            const field = block.querySelector(`[id^="${prefix}"]`);
            if (field) {
                field.id = `${prefix}${newIndex}`;
            }
            const label = block.querySelector(`label[for^="${prefix}"]`);
            if (label) {
                label.htmlFor = `${prefix}${newIndex}`;
            }
        });

        // The collapse toggle button references the body's id via
        // data-bs-target/aria-controls, not id/for, so it needs its own fix.
        const collapseToggle = block.querySelector('[data-bs-target^="#section-body-"]');
        if (collapseToggle) {
            collapseToggle.dataset.bsTarget = `#section-body-${newIndex}`;
            collapseToggle.setAttribute('aria-controls', `section-body-${newIndex}`);
        }
    });

    renumber(container, '.article-section', '[data-section-number]');
}

/**
 * The ids of already-saved sections (data-section-id-field), in their
 * current DOM order — a section added in this edit session but not yet
 * submitted has no id yet, so it's simply left out; its position is
 * captured normally on the next full form Save.
 */
function savedSectionIds(container) {
    return Array.from(container.querySelectorAll(':scope > .article-section'))
        .map((block) => block.querySelector('[data-section-id-field]')?.value)
        .filter(Boolean);
}

function wireSectionReordering(container) {
    const reorderUrl = container.dataset.reorderUrl;

    if (!reorderUrl) {
        return;
    }

    Sortable.create(container, {
        handle: '[data-drag-handle]',
        // Interactive controls (Active switch, collapse toggle, Remove)
        // sit inside the same header row as the drag handle — filter keeps
        // clicks on them working normally instead of starting a drag.
        filter: '[data-no-drag]',
        preventOnFilter: false,
        animation: 150,
        onEnd: async () => {
            renumberSectionAttributes(container);

            const sectionIds = savedSectionIds(container);
            if (sectionIds.length === 0) {
                return;
            }

            showFormLoader('Saving new order…');

            try {
                const response = await fetch(reorderUrl, {
                    method: 'PUT',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.content ?? '',
                    },
                    body: JSON.stringify({ section_ids: sectionIds }),
                });

                if (!response.ok) {
                    throw new Error('Request failed');
                }

                hideFormLoader();
                await alertSuccess('Section order saved.');
            } catch {
                hideFormLoader();
                await alertError('Error', 'Could not save the new section order. Please try again.');
            }
        },
    });
}

/**
 * Swaps each section's collapse-toggle chevron between up (open) and down
 * (closed) as Bootstrap expands/collapses its body. Delegated on the
 * sections container so it keeps working for sections added later, without
 * needing to be re-wired per block.
 */
function wireSectionCollapseIcons(container) {
    const setIcon = (collapseEl, expanded) => {
        const trigger = document.querySelector(`[data-bs-target="#${collapseEl.id}"]`);
        const icon = trigger?.querySelector('[data-collapse-icon]');
        if (icon) {
            icon.classList.toggle('bi-chevron-up', expanded);
            icon.classList.toggle('bi-chevron-down', !expanded);
        }
    };

    container.addEventListener('show.bs.collapse', (event) => setIcon(event.target, true));
    container.addEventListener('hide.bs.collapse', (event) => setIcon(event.target, false));
}

function wireFaqBlock(block) {
    const removeButton = block.querySelector('[data-remove-faq]');

    if (removeButton) {
        removeButton.addEventListener('click', async () => {
            if (await confirmRemoval('FAQ')) {
                block.remove();
                renumber(document.getElementById('article-faqs'), '.article-faq', '[data-faq-number]');
            }
        });
    }
}

// --- Loading overlay (shared markup/classes with adminlte.js's page loader) -

function ensureFormLoader() {
    let loader = document.getElementById('admin-page-loader');

    if (loader) {
        return loader;
    }

    const spinnerSrc = document.body.dataset.pageLoaderSrc || '/logo-spinner.gif';

    loader = document.createElement('div');
    loader.id = 'admin-page-loader';
    loader.className = 'admin-page-loader';
    loader.setAttribute('role', 'status');
    loader.setAttribute('aria-live', 'polite');
    loader.setAttribute('aria-busy', 'true');
    loader.innerHTML = `
        <div class="admin-page-loader__card">
            <img class="admin-page-loader__spinner" src="${spinnerSrc}" alt="" width="64" height="64" aria-hidden="true">
            <p class="admin-page-loader__text">Saving…</p>
        </div>
    `;
    document.body.appendChild(loader);

    return loader;
}

function showFormLoader(message = 'Saving…') {
    const loader = ensureFormLoader();
    const text = loader.querySelector('.admin-page-loader__text');
    if (text) {
        text.textContent = message;
    }
    loader.classList.add('is-visible');
    document.body.style.overflow = 'hidden';
}

function hideFormLoader() {
    const loader = document.getElementById('admin-page-loader');
    if (loader) {
        loader.classList.remove('is-visible');
    }
    document.body.style.overflow = '';
}

// --- AJAX form: validation + submission, no page reload ---------------------

/**
 * Laravel error key 'sections.0.gallery.2.caption' → looks for an input
 * named 'sections[0][gallery][2][caption]', then '…][gallery][2]', '…
 * ][gallery]', and finally 'sections[0]' — walking up a segment at a time
 * until something in the form actually matches, so item-level errors still
 * land somewhere sensible.
 */
function fieldElement(form, dotKey) {
    const parts = dotKey.split('.');

    for (let end = parts.length; end >= 1; end--) {
        const slice = parts.slice(0, end);
        const bracket = slice[0] + slice.slice(1).map((p) => `[${p}]`).join('');

        const exact = form.querySelector(`[name="${bracket}"]`);
        if (exact) {
            return exact;
        }

        const multi = form.querySelector(`[name="${bracket}[]"]`);
        if (multi) {
            return multi;
        }
    }

    return null;
}

function clearErrors(form) {
    form.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
}

/**
 * Marks each invalid field's red border (matching the site-wide convention
 * — see initValidationErrorAlert in adminlte.js — where per-field message
 * text is suppressed in favour of one summary alert) and returns the first
 * invalid field plus the flat list of every message, for that alert.
 */
function applyErrors(form, errors) {
    let firstInvalid = null;
    const messages = [];

    Object.entries(errors).forEach(([key, fieldMessages]) => {
        messages.push(...fieldMessages);

        const el = fieldElement(form, key);
        if (!el) {
            return;
        }

        el.classList.add('is-invalid');

        if (!firstInvalid) {
            firstInvalid = el;
        }
    });

    return { firstInvalid, messages };
}

function revealTabFor(el) {
    const pane = el.closest('.tab-pane');
    if (!pane || !pane.id) {
        return;
    }
    const trigger = document.querySelector(`[data-bs-target="#${pane.id}"]`);
    if (trigger) {
        Tab.getOrCreateInstance(trigger).show();
    }
}

async function alertError(title, text) {
    await Swal.fire({
        title,
        text,
        icon: 'error',
        confirmButtonText: 'OK',
        buttonsStyling: false,
        customClass: swalButtonClasses,
    });
}

async function alertSuccess(title) {
    await Swal.fire({
        title,
        icon: 'success',
        timer: 1800,
        showConfirmButton: false,
        customClass: swalButtonClasses,
    });
}

function escapeHtml(value) {
    return value.replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    })[char]);
}

/**
 * Same bulleted-list SweetAlert style as initValidationErrorAlert in
 * adminlte.js (used for the classic full-page-reload validation flow) —
 * kept consistent here for the AJAX flow.
 */
async function alertValidationMessages(messages) {
    const list = messages.map((message) => `<li>${escapeHtml(String(message))}</li>`).join('');

    await Swal.fire({
        icon: 'error',
        title: messages.length === 1 ? 'Please fix the following' : `Please fix the following ${messages.length} issues`,
        html: `<ul class="text-start mb-0 ps-3">${list}</ul>`,
        confirmButtonText: 'OK',
        buttonsStyling: false,
        customClass: swalButtonClasses,
    });
}

/**
 * "Save as Draft" and "Publish"/"Submit for Review" are both type="submit"
 * buttons on the same form — clicking either records which one in a hidden
 * field (save_action) before the browser's native submit event fires, so
 * the AJAX handler's plain `new FormData(form)` picks it up like any other
 * field, without depending on `event.submitter` support.
 */
function wireSaveActionButtons(form) {
    const field = form.querySelector('[data-save-action-field]');
    if (!field) {
        return;
    }
    form.querySelectorAll('[data-save-action-button]').forEach((button) => {
        button.addEventListener('click', () => {
            field.value = button.dataset.saveActionButton;
        });
    });
}

function wireAjaxForm(form) {
    form.addEventListener('submit', async (event) => {
        // The Preview button posts the form natively to the preview URL in
        // a new tab (its own formaction/formtarget) — nothing to save here.
        if (event.submitter?.hasAttribute('data-preview-button')) {
            return;
        }

        event.preventDefault();
        clearErrors(form);
        showFormLoader(form.dataset.loadingText || 'Saving…');

        let response;

        try {
            response = await fetch(form.action, {
                method: 'POST', // Laravel reads the spoofed _method (PUT) hidden field itself
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: new FormData(form),
            });
        } catch {
            hideFormLoader();
            await alertError('Network error', 'Please check your connection and try again.');
            return;
        }

        if (response.status === 422) {
            const data = await response.json();
            const { firstInvalid, messages } = applyErrors(form, data.errors || {});
            hideFormLoader();

            if (firstInvalid) {
                revealTabFor(firstInvalid);
                firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
                firstInvalid.focus({ preventScroll: true });
            }

            await alertValidationMessages(messages.length > 0 ? messages : [data.message || 'Some information is missing or invalid.']);
            return;
        }

        if (!response.ok) {
            hideFormLoader();
            let message = 'Something went wrong. Please try again.';
            try {
                const data = await response.json();
                message = data.message || message;
            } catch {
                // response wasn't JSON — keep the generic message
            }
            await alertError('Error', message);
            return;
        }

        // Saving an edit (or "Save as Draft" on Add Article) answers with
        // JSON (the re-rendered edit form) instead of a redirect, so the
        // admin stays right where they were.
        if (response.headers.get('Content-Type')?.includes('application/json')) {
            const data = await response.json();
            swapInSavedDraftForm(form, data);
            hideFormLoader();
            await alertSuccess(data.message || 'Saved.');
            return;
        }

        // Success: the server responded with a redirect, which fetch already
        // followed, so response.url is the final destination — navigate
        // there directly rather than reloading the current page.
        window.location.href = response.url;
    });
}

/**
 * Marks $tabTarget (e.g. "#tab-content") as the active tab in a not-yet-
 * mounted copy of the form, so it renders straight onto the tab the admin
 * was on — no fade back from Essentials. Falls back to the markup's own
 * default (Essentials) if that tab doesn't exist in the new form.
 */
function activateTabIn(root, tabTarget) {
    const trigger = tabTarget ? root.querySelector(`[data-bs-toggle="tab"][data-bs-target="${tabTarget}"]`) : null;
    const pane = tabTarget ? root.querySelector(tabTarget) : null;

    if (!trigger || !pane) {
        return;
    }

    root.querySelectorAll('[data-bs-toggle="tab"]').forEach((el) => {
        el.classList.remove('active');
        el.setAttribute('aria-selected', 'false');
    });
    root.querySelectorAll('.tab-content > .tab-pane').forEach((el) => el.classList.remove('show', 'active'));

    trigger.classList.add('active');
    trigger.setAttribute('aria-selected', 'true');
    pane.classList.add('show', 'active');
}

/**
 * Carries each section card's collapsed/expanded state over to the
 * re-rendered form (matched by position, which the save preserves), so a
 * draft save doesn't pop every collapsed section back open.
 */
function carryOverCollapsedSections(oldForm, newRoot) {
    const oldBodies = oldForm.querySelectorAll('#article-sections > .article-section .collapse[id^="section-body-"]');
    const newBodies = newRoot.querySelectorAll('#article-sections > .article-section .collapse[id^="section-body-"]');

    if (oldBodies.length !== newBodies.length) {
        return;
    }

    oldBodies.forEach((oldBody, index) => {
        if (oldBody.classList.contains('show')) {
            return;
        }

        const newBody = newBodies[index];
        newBody.classList.remove('show');

        const toggle = newRoot.querySelector(`[data-bs-target="#${newBody.id}"]`);
        toggle?.setAttribute('aria-expanded', 'false');
        const icon = toggle?.querySelector('[data-collapse-icon]');
        icon?.classList.replace('bi-chevron-up', 'bi-chevron-down');
    });
}

/**
 * After an AJAX save, replaces the form's contents with the
 * server's freshly rendered edit form — picking up the ids of any newly
 * created sections/FAQs/gallery images and the uploaded images' previews —
 * while keeping the same tab, collapsed sections and scroll position. On
 * the create page this also turns the form into the edit form (action,
 * PUT method, URL, heading), so the next save updates this same article
 * instead of creating a second one. The <form> element itself is kept, so
 * its submit handler (wireAjaxForm) stays attached.
 */
function swapInSavedDraftForm(form, data) {
    const template = document.createElement('template');
    template.innerHTML = data.form_html;
    const newForm = template.content.querySelector('form');

    if (!newForm) {
        return;
    }

    const activeTab = form.querySelector('[data-bs-toggle="tab"].active')?.dataset.bsTarget;
    const scrollY = window.scrollY;

    activateTabIn(newForm, activeTab);
    carryOverCollapsedSections(form, newForm);

    form.setAttribute('action', newForm.getAttribute('action'));
    form.innerHTML = newForm.innerHTML;
    wireArticleFormContents(form);

    window.scrollTo(0, scrollY);

    if (data.edit_url && window.location.href !== data.edit_url) {
        window.history.replaceState(null, '', data.edit_url);
    }

    const heading = document.querySelector('[data-edit-heading]');
    if (heading && heading.textContent.trim() !== heading.dataset.editHeading) {
        document.title = document.title.replace(heading.textContent.trim(), heading.dataset.editHeading);
        heading.textContent = heading.dataset.editHeading;
    }
}

// --- "This section has" (Image/Video/Gallery) switch guard -----------------
// Warn + clear when switching a section's media-type choice away from an
// option that already has data entered or a file selected.

/**
 * True if any field inside $el has been filled in — text/url inputs,
 * textareas (including a section's hidden Quill-mirror textarea), selects,
 * or a chosen file.
 */
function hasFilledFields(el) {
    for (const field of el.querySelectorAll('input[type="text"], input[type="url"], textarea')) {
        if (field.value && field.value.trim() !== '') {
            return true;
        }
    }
    for (const field of el.querySelectorAll('select')) {
        if (field.value) {
            return true;
        }
    }
    for (const field of el.querySelectorAll('input[type="file"]')) {
        if (field.files && field.files.length > 0) {
            return true;
        }
    }
    return false;
}

/**
 * Blanks every field inside $el back to its empty state — text/select/file
 * inputs, Quill editors (via their tracked instance), and the
 * dependent-field visibility that goes with them.
 */
function clearFieldsWithin(el) {
    el.querySelectorAll('input[type="text"], input[type="url"], textarea').forEach((field) => {
        field.value = '';
    });
    el.querySelectorAll('select').forEach((field) => {
        field.value = '';
    });
    el.querySelectorAll('input[type="file"]').forEach((field) => {
        field.value = '';
        syncFileClearButton(field);
    });
    el.querySelectorAll('input[type="checkbox"]').forEach((field) => {
        field.checked = false;
    });
    el.querySelectorAll('[data-quill-target]').forEach((editorEl) => {
        editorEl.quillInstance?.setText('');
    });
    el.querySelectorAll('[data-content-position-wrap], [data-video-companion-image-wrap]').forEach((wrap) => {
        wrap.style.display = 'none';
    });
    el.querySelectorAll('[data-image-error]').forEach((error) => {
        error.classList.add('d-none');
        error.textContent = '';
    });
    // Gallery slots are removed entirely rather than just blanked — a pile
    // of empty file/caption rows isn't a meaningful "cleared" state.
    el.querySelectorAll('[data-gallery-slot]').forEach((slot) => slot.remove());
    el.querySelectorAll('[data-add-gallery-slot]').forEach((button) => {
        button.disabled = false;
    });
}

async function confirmMediaTypeSwitch() {
    const result = await Swal.fire({
        title: 'Switch this section’s media type?',
        text: 'The information entered for the current choice will be cleared.',
        icon: 'warning',
        showCancelButton: true,
        focusCancel: true,
        reverseButtons: true,
        confirmButtonText: 'Yes, clear and switch',
        cancelButtonText: 'Stay here',
        buttonsStyling: false,
        customClass: { ...swalButtonClasses, confirmButton: 'btn btn-danger px-3' },
    });

    return result.isConfirmed;
}

/**
 * Intercepts clicks on the "This section has: An Image / A YouTube Video /
 * Gallery Images" radios. If the option currently active has any data
 * entered or a file selected, the click is blocked and a confirmation is
 * shown before that option's fields are cleared and the switch proceeds —
 * cancelling leaves the current choice (and its data) untouched.
 */
function wireMediaTypeGuard(block) {
    const radios = block.querySelectorAll('[data-media-type-option]');

    radios.forEach((radio) => {
        radio.addEventListener('click', (event) => {
            if (radio.checked) {
                return;
            }

            const current = block.querySelector('[data-media-type-option]:checked');
            const currentBlock = current ? block.querySelector(`[data-media-block="${current.value}"]`) : null;

            if (!currentBlock || !hasFilledFields(currentBlock)) {
                return;
            }

            event.preventDefault();

            confirmMediaTypeSwitch().then((confirmed) => {
                if (!confirmed) {
                    return;
                }
                clearFieldsWithin(currentBlock);
                radio.checked = true;
                radio.dispatchEvent(new Event('change', { bubbles: true }));
            });
        });
    });
}

// --- Boot --------------------------------------------------------------

/**
 * Wires every interactive part inside the article form — run once on page
 * load, and again after an AJAX draft save swaps in re-rendered markup
 * (see swapInSavedDraftForm). Each lookup is scoped to $form, so fresh
 * markup never picks up a stale element.
 */
function wireArticleFormContents(form) {
    const essentialsTab = form.querySelector('#tab-essentials');
    if (essentialsTab) {
        wireQuillEditor(essentialsTab);

        // Featured Image / Introduction Image (the article gallery's slot
        // fields are wired by wireGalleryBlock below).
        essentialsTab.querySelectorAll('input[name="hero_image"], input[name="featured_image"]').forEach((input) => {
            input.addEventListener('change', () => validateImageInput(input));
        });
    }

    // The article's own optional Image Gallery (Essentials tab) reuses the
    // section Gallery Images slots/rules as-is.
    const articleGallery = form.querySelector('[data-article-gallery]');
    if (articleGallery) {
        wireGalleryBlock(articleGallery);
    }

    const sectionsContainer = form.querySelector('#article-sections');
    const sectionTemplate = form.querySelector('#section-template');
    const addSectionButton = form.querySelector('#add-section');

    if (sectionsContainer) {
        sectionsContainer.querySelectorAll('.article-section').forEach(wireSectionBlock);
        wireSectionReordering(sectionsContainer);
        wireSectionCollapseIcons(sectionsContainer);
    }

    if (addSectionButton && sectionsContainer && sectionTemplate) {
        addSectionButton.addEventListener('click', () => {
            const index = nextIndex(sectionsContainer, '.article-section');
            const html = sectionTemplate.innerHTML.replaceAll('__INDEX__', String(index));
            const wrapper = document.createElement('div');
            wrapper.innerHTML = html.trim();
            const block = wrapper.firstElementChild;
            sectionsContainer.appendChild(block);
            wireSectionBlock(block);
            slideIn(block);
            renumber(sectionsContainer, '.article-section', '[data-section-number]');
        });
    }

    const faqsContainer = form.querySelector('#article-faqs');
    const faqTemplate = form.querySelector('#faq-template');
    const addFaqButton = form.querySelector('#add-faq');

    if (faqsContainer) {
        faqsContainer.querySelectorAll('.article-faq').forEach(wireFaqBlock);
    }

    if (addFaqButton && faqsContainer && faqTemplate) {
        addFaqButton.addEventListener('click', () => {
            const index = nextIndex(faqsContainer, '.article-faq');
            const html = faqTemplate.innerHTML.replaceAll('__INDEX__', String(index));
            const wrapper = document.createElement('div');
            wrapper.innerHTML = html.trim();
            const block = wrapper.firstElementChild;
            faqsContainer.appendChild(block);
            wireFaqBlock(block);
            slideIn(block);
            renumber(faqsContainer, '.article-faq', '[data-faq-number]');
        });
    }

    wireSaveActionButtons(form);
    wireHomeSectionToggles();
}

document.addEventListener('DOMContentLoaded', () => {
    const articleForm = document.querySelector('[data-ajax-form]');
    if (articleForm) {
        wireFileClearButtons();
        wireArticleFormContents(articleForm);
        wireAjaxForm(articleForm);
    }
});
