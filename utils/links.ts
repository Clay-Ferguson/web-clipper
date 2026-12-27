/** Marks the links that toMarkdown() writes as text only. */
const REPEATED = 'linkAbove';
const NOTE = '(link above)';

const LINK = 'a[href]';
const BLOCK =
  'address, article, aside, blockquote, dd, details, div, dl, dt, fieldset, figcaption, figure, footer, form, ' +
  'h1, h2, h3, h4, h5, h6, header, hr, li, main, nav, ol, p, pre, section, summary, table, ul';
/** Taking a link out of one of these would leave an empty item or cell, or change what is quoted. */
const CONTAINER = 'li, td, th, caption, blockquote';
const HEADING = 'h1, h2, h3, h4, h5, h6';

/**
 * Makes sure each address is linked once: links that directly follow each other become
 * one, and any other link to an address that was already linked, in this selection or in
 * the file it is added to (`linked`), is marked to be written as text. What is left to be
 * written as a link gets to be on one line. Changes `root`.
 *
 * All links are made https first, as pages with content from many people often have the
 * same address both ways. `linked` may still have http links, from before this was done.
 */
export function normalizeLinks(root: HTMLElement, linked: Iterable<string>): void {
  for (const link of linksIn(root)) link.setAttribute('href', toHttps(url(link)));
  const seen = new Set(Array.from(linked, toHttps));
  removeEmptyLinks(root, seen);
  mergeAdjacentLinks(root);

  for (const link of linksIn(root)) {
    if (seen.has(url(link))) link.dataset[REPEATED] = '';
    else putOnOneLine(link);
    seen.add(url(link));
  }
}

/** Markdown does not allow blank lines in a link, and many viewers then show it as plain text. */
function putOnOneLine(link: HTMLElement): void {
  if (link.title) link.title = link.title.replace(/\s+/g, ' ').trim();
  spaceOutPictures(link);
  link.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
  if (isBlock(link)) flattenBlocks(link);
  collapseSpaces(link);
}

function flattenBlocks(link: HTMLElement): void {
  const doc = link.ownerDocument;
  const heading = link.querySelector<HTMLElement>(HEADING);
  const inHeading = link.closest(HEADING);
  if (heading && !inHeading && visibleContent(link).every((node) => heading.contains(node))) {
    // Nothing but a heading: the link can go inside it.
    const outer = doc.createElement(heading.localName);
    link.replaceWith(outer);
    outer.append(link);
  } else if (!link.closest(`${HEADING}, strong, b, em, i, del, s`)) {
    // It was apart from what is around it, so keep it that way.
    const outer = doc.createElement('div');
    link.replaceWith(outer);
    outer.append(link);
    link.querySelectorAll(HEADING).forEach((element) => {
      const strong = doc.createElement('strong');
      element.querySelectorAll('strong, b').forEach((e) => e.replaceWith(...Array.from(e.childNodes)));
      strong.append(...Array.from(element.childNodes));
      element.replaceWith(' ', strong, ' ');
    });
  }
  link.querySelectorAll('pre').forEach((pre) => {
    const code = doc.createElement('code');
    code.textContent = pre.textContent!.replace(/\s*\n\s*/g, ' ').trim();
    pre.replaceWith(' ', code, ' ');
  });
  link.querySelectorAll('hr').forEach((hr) => hr.replaceWith(' '));
  link.querySelectorAll(`${BLOCK}, thead, tbody, tfoot, tr, td, th, caption`).forEach((element) => {
    element.replaceWith(' ', ...Array.from(element.childNodes), ' ');
  });
}

/** Turndown does this too, but not right after a picture. */
function collapseSpaces(link: HTMLElement): void {
  const walker = link.ownerDocument.createTreeWalker(link, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let afterSpace = false;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) {
      const text: string = node.textContent!.replace(/[ \t\r\n]+/g, ' ').replace(/^ /, afterSpace ? '' : ' ');
      node.textContent = text;
      if (text) afterSpace = text.endsWith(' ');
    } else if (/^(IMG|INPUT)$/.test(node.nodeName)) {
      afterSpace = false;
    }
  }
}

/** On the page they are often set apart from the text by styling alone. */
function spaceOutPictures(link: HTMLElement): void {
  const content = visibleContent(link);
  for (let i = 1; i < content.length; i++) {
    if (content[i - 1]!.nodeName === 'IMG' || content[i]!.nodeName === 'IMG') {
      content[i]!.parentNode!.insertBefore(link.ownerDocument.createTextNode(' '), content[i]!);
    }
  }
}

/**
 * Some pages lay an empty link over a whole card. It cannot be seen, so "above" must not
 * refer to it, and it is only kept if nothing else has its address.
 */
function removeEmptyLinks(root: HTMLElement, linked: Set<string>): void {
  const links = linksIn(root);
  const seen = new Set([...linked, ...links.filter((link) => !isEmpty(link)).map(url)]);
  for (const link of links.filter(isEmpty)) {
    if (seen.has(url(link))) link.remove();
    seen.add(url(link));
  }
}

/** Typically a picture and the title below it, each with its own link to the same page. */
function mergeAdjacentLinks(root: HTMLElement): void {
  const content = visibleContent(root);
  for (let i = 1; i < content.length; i++) {
    // Looked up each time, as an earlier merge may have put the content in another link.
    const first = linkAround(content[i - 1]!);
    const second = linkAround(content[i]!);
    if (!first || !second || first === second || url(first) !== url(second)) continue;
    if (first.contains(second) || second.contains(first)) continue;
    if (first.closest(CONTAINER) !== second.closest(CONTAINER)) continue;
    mergeLinks(first, second);
  }
}

/** Puts one link around both, along with the headings, paragraphs etc. that they are in. */
function mergeLinks(first: HTMLElement, second: HTMLElement): void {
  const a = wholeElement(first, second);
  const b = wholeElement(second, first);
  const siblings = a.parentNode === b.parentNode;
  const inline = siblings && !isBlock(a) && !isBlock(b);
  // Blocks cannot be put into the middle of a sentence.
  if (!inline && !(standsAlone(a) && standsAlone(b))) return;

  const link = first.cloneNode(false) as HTMLElement;
  a.before(link);
  if (inline) {
    // Along with anything invisible between them.
    while (link.nextSibling !== b) link.append(link.nextSibling!);
    link.append(' ', b);
  } else {
    for (const element of [a, b]) {
      if (isBlock(element)) {
        link.append(element);
      } else {
        const block = link.ownerDocument.createElement('div');
        block.append(element);
        link.append(block);
      }
    }
  }
  for (const old of [first, second]) old.replaceWith(...Array.from(old.childNodes));
}

/** The outermost element that has nothing visible in it but `link`, and does not contain `other`. */
function wholeElement(link: HTMLElement, other: HTMLElement): HTMLElement {
  let element = link;
  for (let parent = link.parentElement; parent && !parent.contains(other); parent = parent.parentElement) {
    if (visibleContent(parent).some((node) => !link.contains(node))) break;
    element = parent;
  }
  return element;
}

/** Whether `element` has no text or other inline content right before or after it. */
function standsAlone(element: HTMLElement): boolean {
  if (isBlock(element)) return true;
  return (['previousSibling', 'nextSibling'] as const).every((direction) => {
    let node = element[direction];
    while (node && visibleContent(node).length === 0) node = node[direction];
    return !node || isBlock(node);
  });
}

/** Text, images and the like in document order, without the elements around them. */
export function visibleContent(node: Node): Node[] {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent!.trim() ? [node] : [];
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const element = node as HTMLElement;
  if (element.matches('img, input, hr') || (element.matches(LINK) && isEmpty(element))) return [element];
  return Array.from(element.childNodes).flatMap(visibleContent);
}

export function isBlock(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  return (node as Element).matches(BLOCK) || !!(node as Element).querySelector(BLOCK);
}

function linkAround(node: Node): HTMLElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest<HTMLElement>(LINK) ?? null;
}

const linksIn = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>(LINK));
const toHttps = (address: string) => address.replace(/^http:/i, 'https:');
const url = (link: HTMLElement) => link.getAttribute('href')!;
const isEmpty = (link: HTMLElement) => !link.textContent?.trim() && !link.querySelector('img');

export function isRepeatedLink(node: Node): boolean {
  return node.nodeName === 'A' && REPEATED in (node as HTMLElement).dataset;
}

/** `content` is the Markdown inside the link, which may be several blocks. */
export function repeatedLink(content: string): string {
  const text = content.trimEnd();
  if (!text) return content;
  // Text after a closing code fence or a table row would become part of the block.
  const separator = /^[ \t]*(```|~~~|\|)/.test(text.slice(text.lastIndexOf('\n') + 1)) ? '\n\n' : ' ';
  return `${text}${separator}${NOTE}${content.slice(text.length)}`;
}

/** The addresses that links in `markdown` go to, leaving out images and links without text. */
export function linkedUrls(markdown: string): string[] {
  const withoutImages = markdown.replace(/!\[(?:\\.|[^\]\\])*\]\((?:\\.|[^)\\])*\)/g, 'image');
  const links = withoutImages.matchAll(/(?<![\\[])\]\((?:<((?:\\.|[^>\\\n])*)>|((?:\\.|[^\s()\\])+))/g);
  return [...new Set(Array.from(links, (m) => (m[1] ?? m[2]!).replace(/\\([<>()])/g, '$1')))];
}
