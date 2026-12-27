/** Marks the links that toMarkdown() writes as text only. */
const REPEATED = 'linkAbove';
const NOTE = '(link above)';

/**
 * Finds links to an address that was already linked, in this selection or in the
 * file it is added to (`linked`). Changes `root`.
 */
export function markRepeatedLinks(root: HTMLElement, linked: Iterable<string>): void {
  const seen = new Set(linked);
  const links = Array.from(root.querySelectorAll<HTMLElement>('a[href]'));
  const url = (link: HTMLElement) => link.getAttribute('href')!;
  const visible = (link: HTMLElement) => !!link.textContent?.trim() || !!link.querySelector('img');
  const visibleUrls = new Set(links.filter(visible).map(url));

  for (const link of links) {
    if (!visible(link)) {
      // Some pages lay an empty link over a whole card. "Above" must not refer to one of
      // those, as it cannot be seen, so it is only kept if nothing else has its address.
      if (seen.has(url(link)) || visibleUrls.has(url(link))) {
        link.remove();
        continue;
      }
    } else if (seen.has(url(link))) {
      link.dataset[REPEATED] = '';
    }
    seen.add(url(link));
  }
}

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
