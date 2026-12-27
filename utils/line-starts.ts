/**
 * Markdown shows a line that starts with four spaces or a tab as code, so no line of text
 * may start with any. The indentation that has to stay, in lists and code blocks, is
 * written with stand-ins until all other is gone. These control characters have no use in
 * the text of a page. Do not use ones that Unicode reserves, such as U+FDD0: the build
 * writes them out as they are, and Chrome then refuses to load the script.
 */
const SPACE = '\u0001';
const TAB = '\u0002';

/** Removes white space of any kind, including the kinds that cannot be seen. */
export function trimLineStarts(text: string): string {
  return text.replace(/^(?:[^\S\n]|[\u200B\u2060])+/gm, '');
}

/** For code, in which the start of a line matters. */
export function protectLineStarts(code: string): string {
  return code.replace(/^[ \t]+/gm, (start) => start.replaceAll(' ', SPACE).replaceAll('\t', TAB));
}

/** Indents all lines but the first, and leaves empty lines empty. */
export function indentRest(text: string, width: number): string {
  return text.replace(/\n(?!\n|$)/g, `\n${SPACE.repeat(width)}`);
}

export function restoreLineStarts(text: string): string {
  return text.replaceAll(SPACE, ' ').replaceAll(TAB, '\t');
}

/** The same for text typed as Markdown, where only the text itself tells what is a list or code. */
export function trimTypedLineStarts(text: string): string {
  let fence = '';
  let inList = false;
  return text
    .split('\n')
    .map((line) => {
      const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? '';
      if (fence) {
        if (marker.startsWith(fence)) fence = '';
        return line;
      }
      const item = /^\s*(?:[-*+]|\d+[.)])\s/.test(line);
      // A list goes on until a line that is not indented.
      if (item) inList = true;
      else if (/^\S/.test(line)) inList = false;
      fence = marker;
      return inList ? line : trimLineStarts(line);
    })
    .join('\n');
}
