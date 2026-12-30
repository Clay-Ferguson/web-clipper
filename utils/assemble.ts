import { linkedUrls } from './links';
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
 * Takes the clip's images out of the text, for when they are not to be saved. This works on
 * the Markdown and not on the page, since the text may have been changed in the editor.
 */
export function withoutImages(clip: ClipResult): ClipResult {
  if (!clip.images.length) return clip;
  const image = `!\\[(?:\\\\.|[^\\]\\\\])*\\]\\(webclip-${clip.nonce}-\\d+-image\\)`;
  const images = `${image}(?:\\s*${image})*`;
  const address = '\\((?:<(?:\\\\.|[^>\\\\\\n])*>|(?:\\\\.|[^\\s()\\\\])+)(?:\\s+"(?:\\\\.|[^"\\\\])*")?\\)';
  const marker = '(?:[-*+>]|\\d+\\.|#{1,6})[ \\t]+';
  // With the blank lines below it if there is one above too, or both would be left.
  const lineEnd = '(?:(?<=(?:(?<![^])|\\n\\n)[^\\n]*)\\n+|\\n|$(?![^]))';
  // Bold and the like with nothing else in it, which would leave only the asterisks.
  const emphasized = new RegExp(`(?<![\\\\*_~])(\\*{1,3}|_{1,3}|~~)(${images})\\1(?![*_~])`, 'g');
  const placeholder = `![](${imageToken(clip.nonce, 0)})`;

  const markdown = clip.markdown
    .replace(emphasized, '$2')
    // A link with nothing else in it goes too, unless a "(link above)" further down refers to it.
    .replace(new RegExp(`(?<![\\\\!])\\[\\s*(${images})\\s*\\](${address})`, 'g'), (link, inside: string, target: string) => {
      if (!clip.textLinks?.includes(linkedUrls(link)[0]!)) return placeholder;
      return inside.replace(/^!(\[(?:\\.|[^\]\\])*\])[^]*$/, '$1') + target;
    })
    .replace(emphasized, '$2')
    // The same for one that is itself only a "(link above)".
    .replace(new RegExp(`(^[ \\t]*(?:${marker})*|\\|[ \\t]*)${images} \\(link above\\)`, 'gm'), `$1${placeholder}`)
    // List items and headings that would be empty, unless there is more of the item below.
    .replace(new RegExp(`^([ \\t]*)(?:${marker})+(?:${image}[ \\t]*)+${lineEnd}(?!\\n*\\1[ \\t]+\\S)`, 'gm'), '')
    // The text after an image takes its place: bold text, for one, cannot start with a space.
    .replace(new RegExp(`(?<=(?:^|[\\s(]|(?<![\\\\!])\\[)[*_~[(]*)(?:${image}[ \\t]+)+(?=\\S)`, 'gm'), '')
    // Nor can it end with one.
    .replace(new RegExp(`(?<=\\S)(?:[ \\t]+${image})+(?=[\\]*_~]+(?:[\\s().,;:!?]|$))`, 'gm'), '')
    // At the end of a line, along with the space before it.
    .replace(new RegExp(`^(?![ \\t]*(?:${marker})*!)(.*\\S)[ \\t]+(?:${image}[ \\t]*)+$`, 'gm'), '$1')
    // The words on both sides would become one.
    .replace(new RegExp(`(?<=[\\p{L}\\p{N}])(?:${image})+(?=[\\p{L}\\p{N}])`, 'gu'), ' ');
  const none = clip.images.map(() => null);
  return { ...clip, markdown: `${linkImages(markdown, clip.nonce, none).trimEnd()}\n`, images: [] };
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
