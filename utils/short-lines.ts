import { isBlock, visibleContent } from './links';

/** Lines with fewer characters than this, not counting spaces, are left out. */
const MIN_CHARACTERS = 6;

/** These are not lines of text, and a table would break if it lost a cell. */
const NOT_TEXT = 'img, input, hr, pre, table';

/**
 * Removes lines such as "Reply" or "2h", which social media pages are full of. It goes by
 * whole lines, so short words within a sentence stay. Changes `root`.
 */
export function removeShortLines(root: HTMLElement): void {
  const short = shortLines(root);
  const left = visibleContent(root).some((node) => node.nodeName !== 'HR' && !short.some((s) => s.contains(node)));
  // If there is nothing else, then a short text is what was meant to be clipped.
  if (left) short.forEach((node) => node.parentNode!.removeChild(node));
}

function shortLines(block: Element): Node[] {
  if (block.matches(NOT_TEXT)) return [];
  const found: Node[] = [];
  let line: Node[] = [];
  const endLine = () => {
    // "Fruit" with a list below it: without it, that list would be in an empty item.
    const label = block.matches('li') && !!block.querySelector(':scope > ul, :scope > ol');
    if (!label && isShort(line)) found.push(...line);
    line = [];
  };
  for (const child of Array.from(block.childNodes)) {
    if (!isBlock(child)) {
      line.push(child);
      continue;
    }
    endLine();
    if (isShort([child])) found.push(child);
    else found.push(...shortLines(child as Element));
  }
  endLine();
  return found;
}

function isShort(nodes: Node[]): boolean {
  const text = nodes.map((node) => node.textContent).join('');
  // Counts an emoji as one, and invisible characters not at all.
  if (Array.from(text.replace(/[\s\p{Cf}]/gu, '')).length >= MIN_CHARACTERS) return false;
  return !nodes.some((node) => node instanceof Element && (node.matches(NOT_TEXT) || node.querySelector(NOT_TEXT)));
}
