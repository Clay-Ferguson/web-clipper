import TurndownService from 'turndown';
import { strikethrough, tables, taskListItems } from '@joplin/turndown-plugin-gfm';
import { isRepeatedLink, markRepeatedLinks, repeatedLink } from './links';
import { imageToken } from './types';

/**
 * Converts content copied by selection.ts. Changes `root`.
 * `linked` lists addresses the file already has links to, which are not repeated.
 */
export function toMarkdown(root: HTMLElement, nonce: string, linked: string[] = []): string {
  root.querySelectorAll('pre').forEach(normalizeCodeBlock);
  // Innermost first, so a layout table is judged after the tables inside it.
  Array.from(root.querySelectorAll('table')).reverse().forEach(normalizeTable);
  markRepeatedLinks(root, linked);

  const turndown = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    hr: '---',
  });
  turndown.use([tables, strikethrough, taskListItems]);
  turndown.addRule('clipImage', {
    filter: 'img',
    replacement: (_content, node) => {
      const img = node as HTMLImageElement;
      const alt = img.alt.replace(/\s+/g, ' ').trim().replace(/[\\[\]]/g, '\\$&');
      return `![${alt}](${imageToken(nonce, Number(img.dataset.clip))})`;
    },
  });
  turndown.addRule('repeatedLink', {
    filter: (node) => isRepeatedLink(node),
    replacement: repeatedLink,
  });
  return turndown.turndown(root).trim() + '\n';
}

/** Turndown only fences <pre><code>, and highlighters fill it with markup. */
function normalizeCodeBlock(pre: HTMLElement): void {
  const doc = pre.ownerDocument;
  const classes = [pre.querySelector('code'), pre, pre.parentElement].map((e) => e?.className ?? '').join(' ');
  const language = /(?:language|lang|highlight-source|highlight-text)-([\w+#]+)/.exec(classes)?.[1];
  pre.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  // Highlighters that render each line as a block element have no newlines at all.
  pre.querySelectorAll('div').forEach((div) => {
    if (!div.querySelector('div') && !/\n$/.test(div.textContent ?? '')) div.append('\n');
  });
  const code = doc.createElement('code');
  if (language) code.className = `language-${language}`;
  code.textContent = pre.textContent;
  pre.replaceChildren(code);
}

function normalizeTable(table: HTMLTableElement): void {
  const cells = Array.from(table.querySelectorAll<HTMLElement>('td, th'));
  if (cells.length <= 1 || table.querySelector('table')) {
    // Used for page layout, not data.
    const parts = Array.from(table.querySelectorAll<HTMLElement>('thead, tbody, tfoot, tr, td, th'));
    const own = [table, ...parts.filter((el) => el.closest('table') === table)];
    own.reverse().forEach((el) => rename(el, 'div'));
    return;
  }
  // Markdown cells hold one line of inline content.
  for (const cell of cells) {
    cell.querySelectorAll('hr').forEach((e) => e.remove());
    cell.querySelectorAll('pre').forEach((e) => {
      const code = e.ownerDocument.createElement('code');
      code.textContent = e.textContent!.replace(/\s*\n\s*/g, ' ').trim();
      e.replaceWith(code);
    });
    cell.querySelectorAll('li').forEach((e) => {
      e.prepend('• ');
      rename(e, 'div');
    });
    cell.querySelectorAll<HTMLElement>('ul, ol, blockquote').forEach((e) => rename(e, 'div'));
    cell.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6').forEach((e) => rename(e, 'strong'));
  }
}

function rename(el: HTMLElement, tag: string): void {
  const copy = el.ownerDocument.createElement(tag);
  copy.append(...Array.from(el.childNodes));
  el.replaceWith(copy);
}
