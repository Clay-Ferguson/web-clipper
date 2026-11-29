import type { ClipImage } from './types';

/**
 * Copies the selected nodes into an inert document.
 *
 * Range.cloneContents() is avoided on purpose: cloning an <img> inside the live
 * document can start a new request, and the copy no longer tells us whether the
 * original was loaded, visible, or which URL it was showing.
 */

const SKIP = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'IFRAME', 'OBJECT', 'EMBED',
  'VIDEO', 'AUDIO', 'CANVAS', 'SVG', 'SELECT', 'TEXTAREA', 'BUTTON', 'SOURCE',
]);
const LISTS_AND_TABLES = new Set(['UL', 'OL', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR']);
const KEEP_ANCESTORS = new Set([
  'PRE', 'CODE', 'A', 'STRONG', 'B', 'EM', 'I', 'DEL', 'S', 'BLOCKQUOTE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
]);
const KEEP_ATTRIBUTES = ['align', 'colspan', 'start', 'class', 'type', 'role', 'aria-checked', 'title'];
const LAZY_ATTRIBUTES = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy'];

export interface SelectedContent {
  root: HTMLElement;
  images: ClipImage[];
}

interface Context {
  range: Range;
  doc: Document;
  images: ClipImage[];
}

export function copySelection(selection: Selection): SelectedContent | null {
  const doc = document.implementation.createHTMLDocument('');
  const root = doc.createElement('div');
  const images: ClipImage[] = [];

  for (let i = 0; i < selection.rangeCount; i++) {
    const range = selection.getRangeAt(i);
    if (range.collapsed) continue;
    const copy = copyWithAncestors({ range, doc, images });
    if (copy) root.append(copy);
  }
  return root.textContent?.trim() || root.querySelector('img') ? { root, images } : null;
}

/** Selected text of a focused text field, which is not part of the page selection. */
export function selectedFieldText(active: Element | null): string {
  if (active instanceof HTMLInputElement) {
    if (active.type === 'password') return '';
  } else if (!(active instanceof HTMLTextAreaElement)) {
    return '';
  }
  const { selectionStart: start, selectionEnd: end } = active;
  return start === null || end === null ? '' : active.value.slice(start, end);
}

/** Selecting text inside e.g. a code block should still yield a code block. */
function copyWithAncestors(ctx: Context): Node | null {
  const common = ctx.range.commonAncestorContainer;
  const element = common instanceof Element ? common : common.parentElement;
  let copy: Node | null = copyNode(common, false, ctx);
  if (!copy) return null;
  // A lone item or cell makes no sense outside its list or table.
  if (copy instanceof HTMLElement && /^(LI|TD|TH|BODY|HTML)$/.test(copy.tagName)) {
    const div = ctx.doc.createElement('div');
    div.append(...Array.from(copy.childNodes));
    copy = div;
  }

  // The common ancestor is a fragment of a table: rebuild the rest of it.
  let top = element;
  while (top && LISTS_AND_TABLES.has(top.tagName) && !['UL', 'OL', 'TABLE'].includes(top.tagName)) {
    top = top.parentElement;
    if (top && LISTS_AND_TABLES.has(top.tagName)) copy = wrap(copy, top, ctx);
  }

  for (let a = common.parentElement; a && a !== document.body; a = a.parentElement) {
    if (KEEP_ANCESTORS.has(a.tagName)) copy = wrap(copy, a, ctx);
  }
  return copy;
}

function wrap(child: Node, original: Element, ctx: Context): HTMLElement {
  const wrapper = copyElementShell(original, ctx.doc);
  wrapper.append(child);
  return wrapper;
}

function copyNode(node: Node, full: boolean, ctx: Context): Node | null {
  const { range, doc } = ctx;
  if (!full && !range.intersectsNode(node)) return null;

  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node as Text).data;
    const start = !full && node === range.startContainer ? range.startOffset : 0;
    const end = !full && node === range.endContainer ? range.endOffset : text.length;
    return end > start ? doc.createTextNode(text.slice(start, end)) : null;
  }
  if (!(node instanceof Element)) {
    if (!(node instanceof Document)) return null;
    return node.body ? copyNode(node.body, full, ctx) : null;
  }

  const tag = node.tagName.toUpperCase();
  const style = getComputedStyle(node);
  if (style.display === 'none') return null;
  if (tag === 'IMG') return copyImage(node as HTMLImageElement, ctx);
  // Line numbers, "Copy" buttons and the like; but some sites put photos in buttons.
  const skipped = SKIP.has(tag) || style.userSelect === 'none';
  if (skipped && (tag === 'SVG' || !node.querySelector('img')) && tag !== 'INPUT') return null;
  if (tag === 'INPUT' && (node as HTMLInputElement).type !== 'checkbox') return null;

  const childrenFull =
    full || !(node.contains(range.startContainer) || node.contains(range.endContainer));
  const copy = copyElementShell(node, doc, style.display);
  let firstItem: Element | null = null;

  for (const child of childrenOf(node, childrenFull)) {
    if (skipped && child.nodeType === Node.TEXT_NODE) continue;
    const childCopy = copyNode(child, childrenFull, ctx);
    if (!childCopy) continue;
    if (child instanceof HTMLLIElement) {
      // Only its edge was touched: an empty bullet would also shift the numbering.
      const empty = !childCopy.textContent?.trim() && !(childCopy as Element).querySelector('img, input');
      if (empty) continue;
      firstItem ??= child;
    }
    copy.append(childCopy);
  }
  // Keep the real numbering when the selection starts partway through a list.
  if (tag === 'OL' && firstItem) {
    const items = Array.from(node.children).filter((c) => c.tagName === 'LI');
    copy.setAttribute('start', String((node as HTMLOListElement).start + items.indexOf(firstItem)));
  }
  return copy;
}

function childrenOf(node: Element, full: boolean): Node[] {
  if (full && node.shadowRoot) return Array.from(node.shadowRoot.childNodes);
  if (full && node instanceof HTMLSlotElement) {
    const assigned = node.assignedNodes();
    if (assigned.length) return assigned;
  }
  return Array.from(node.childNodes);
}

function copyElementShell(node: Element, doc: Document, display = ''): HTMLElement {
  let tag = node.localName;
  // Turndown decides block or inline by tag name, so make the tag match the page.
  if (tag === 'span' || tag === 'slot' || tag.includes('-') || tag === 'button' || tag === 'label') {
    tag = /^(block|flex|grid|list-item|flow-root|table)/.test(display) ? 'div' : 'span';
  }
  const copy = doc.createElement(tag);
  for (const name of KEEP_ATTRIBUTES) {
    const value = node.getAttribute(name);
    if (value !== null) copy.setAttribute(name, value);
  }
  if (node instanceof HTMLAnchorElement && /^(https?|mailto|tel|ftp|file):/.test(node.href)) {
    copy.setAttribute('href', node.href);
  }
  if (node instanceof HTMLInputElement) (copy as HTMLInputElement).checked = node.checked;
  return copy;
}

function copyImage(img: HTMLImageElement, ctx: Context): HTMLElement | null {
  const src = absolute(img.getAttribute('src'));
  const shown = absolute(img.currentSrc);
  const lazy = LAZY_ATTRIBUTES.map((n) => absolute(img.getAttribute(n))).find(Boolean) ?? '';
  const loadedTiny = img.complete && img.naturalWidth === 1 && img.naturalHeight === 1;
  const declaredTiny = img.getAttribute('width') === '1' && img.getAttribute('height') === '1';

  // A lazy-loading page may still be showing a placeholder instead of the picture.
  const placeholder = lazy !== '' && (!src || src.startsWith('data:') || loadedTiny);
  if (!placeholder && (loadedTiny || declaredTiny)) return null; // tracking pixel

  let image: ClipImage;
  if (placeholder) {
    image = { memoryUrls: [lazy], url: lazy };
  } else {
    // Chrome files a plain <img> under its src attribute even when srcset picked
    // another file, but an <img> inside <picture> under the file it picked.
    const inPicture = img.parentElement?.tagName === 'PICTURE';
    const memoryUrls = (inPicture ? [shown, src] : [src, shown]).filter(Boolean);
    const url = shown || src || largestSource(img);
    if (!url) return null;
    image = { memoryUrls: [...new Set(memoryUrls)], url };
  }

  let index = ctx.images.findIndex((i) => i.url === image.url);
  if (index < 0) index = ctx.images.push(image) - 1;

  const copy = ctx.doc.createElement('img');
  copy.dataset.clip = String(index);
  copy.alt = img.alt || img.title || 'image';
  return copy;
}

/** Largest candidate of a srcset, for images that have not been loaded at all. */
function largestSource(img: HTMLImageElement): string {
  const sets = [img.srcset, ...Array.from(img.parentElement?.querySelectorAll('source') ?? [], (s) => s.srcset)];
  let best = { url: '', size: -1 };
  for (const part of sets.join(', ').split(/,\s+/)) {
    const [url = '', size = '1'] = part.trim().split(/\s+/);
    if (url && parseFloat(size) > best.size) best = { url, size: parseFloat(size) };
  }
  return absolute(best.url);
}

function absolute(url: string | null | undefined): string {
  if (!url?.trim()) return '';
  try {
    return new URL(url, document.baseURI).href;
  } catch {
    return '';
  }
}
