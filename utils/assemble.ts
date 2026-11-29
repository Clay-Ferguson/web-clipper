import { imageToken } from './types';

/**
 * Replaces image tokens with links. `targets[i]` is a local file name, a remote
 * URL, or null when the image could not be kept at all.
 */
export function linkImages(markdown: string, nonce: string, targets: (string | null)[]): string {
  return targets.reduce<string>((text, target, i) => {
    const token = imageToken(nonce, i);
    if (target === null) {
      return text.replace(new RegExp(`!\\[(?:\\\\.|[^\\]\\\\])*\\]\\(${token}\\)`, 'g'), '');
    }
    const url = target.replace(/[\s()<>|]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
    return text.replaceAll(token, () => url);
  }, markdown);
}
