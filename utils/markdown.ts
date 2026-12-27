import TurndownService from 'turndown';
import { strikethrough, tables, taskListItems } from '@joplin/turndown-plugin-gfm';
import { indentRest, protectLineStarts, restoreLineStarts, trimLineStarts } from './line-starts';
import { isRepeatedLink, normalizeLinks, repeatedLink } from './links';
import { removeShortLines } from './short-lines';
import { imageToken } from './types';

/**
 * Converts content copied by selection.ts. Changes `root`.
 * `linked` lists addresses the file already has links to, which are not repeated.
 */
export function toMarkdown(root: HTMLElement, nonce: string, linked: string[] = []): string {
  root.querySelectorAll('pre').forEach(normalizeCodeBlock);
  // Innermost first, so a layout table is judged after the tables inside it.
  Array.from(root.querySelectorAll('table')).reverse().forEach(normalizeTable);
  // Before the links, so that "(link above)" cannot refer to one that was left out.
  removeShortLines(root);
  normalizeLinks(root, linked);
  root.querySelectorAll('pre > code').forEach((code) => {
    code.textContent = protectLineStarts(code.textContent!);
  });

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
  // As Turndown writes these, but without stray spaces at the start of the lines in them.
  turndown.addRule('listItem', {
    filter: 'li',
    replacement: (content, node) => {
      const list = node.parentNode as HTMLElement;
      const number = Number(list.getAttribute('start') ?? 1) + Array.from(list.children).indexOf(node as HTMLElement);
      const prefix = list.nodeName === 'OL' ? `${number}.  ` : '-   ';
      const text = trimLineStarts(content).replace(/^\n+|\n+$/g, '');
      const end = (/\n$/.test(content) ? '\n' : '') + (node.nextSibling ? '\n' : '');
      return prefix + indentRest(text, prefix.length) + end;
    },
  });
  turndown.addRule('blockquote', {
    filter: 'blockquote',
    replacement: (content) => {
      const text = trimLineStarts(content).replace(/^\n+|\n+$/g, '');
      return `\n\n${text.replace(/^/gm, '> ')}\n\n`;
    },
  });
  return restoreLineStarts(trimLineStarts(turndown.turndown(root)).trim()) + '\n';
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
