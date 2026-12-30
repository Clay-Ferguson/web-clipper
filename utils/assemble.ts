import { imageToken, type ClipResult } from './types';

/** What may come before the text of a line: indentation, quote and list markers, a link's bracket. */
const LINE_START = /^[ \t]*(?:(?:[-*+>]|\d+\.)[ \t]+)*\[?$/;

/** Leaves out images whose token is no longer in the text, as when it was deleted in the editor. */
export function dropUnusedImages(clip: ClipResult): ClipResult {
  const images: ClipResult['images'] = [];
  let markdown = clip.markdown;
  clip.images.forEach((image, i) => {
    const token = imageToken(clip.nonce, i);
    if (!markdown.includes(token)) return;
    // Tokens go by position, so the ones after a dropped image move up.
    markdown = markdown.replaceAll(token, imageToken(clip.nonce, images.length));
    images.push(image);
  });
  return { ...clip, markdown, images };
}

/**
 * Replaces image tokens with links. `targets[i]` is a local file name, a remote
 * URL, or null when the image could not be kept at all.
 */
export function linkImages(markdown: string, nonce: string, targets: (string | null)[]): string {
  return targets.reduce<string>((text, target, i) => {
    const token = imageToken(nonce, i);
    if (target === null) {
      const image = new RegExp(`!\\[(?:\\\\.|[^\\]\\\\])*\\]\\(${token}\\)(\\s*)`, 'g');
      return text.replace(image, (match: string, gap: string, offset: number, all: string) => {
        const before = all.slice(0, offset).split('\n').pop()!;
        if (!LINE_START.test(before) || offset + match.length === all.length) return gap;
        // What follows takes its place, or it would start with a space, or be indented below
        // an empty list item, which makes it code. Unless it is outside the list or quote.
        const lineEnd = gap.indexOf('\n');
        const indent = gap.length - gap.lastIndexOf('\n') - 1;
        return lineEnd < 0 || indent >= before.length ? '' : gap.slice(lineEnd);
      });
    }
    const url = target.replace(/[\s()<>|]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
    return text.replaceAll(token, () => url);
  }, markdown);
}
