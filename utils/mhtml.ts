import { bytesToBase64 } from './base64';
import type { ImageData64 } from './types';

/**
 * Reads the image parts out of an MHTML page saved by chrome.pageCapture, keyed
 * by URL. Chrome writes loaded images from memory, so this costs no requests.
 * Only handles what Chrome itself writes.
 */
export function readMhtmlImages(bytes: Uint8Array): Map<string, ImageData64> {
  const images = new Map<string, ImageData64>();
  // The file is ASCII: Chrome encodes images as base64 and text as quoted-printable.
  const text = new TextDecoder('latin1').decode(bytes);
  const boundary = /boundary="([^"]+)"/.exec(text.slice(0, 8192))?.[1];
  if (!boundary) return images;

  for (const part of text.split(`--${boundary}`).slice(1)) {
    const split = part.indexOf('\r\n\r\n');
    if (split < 0) continue;
    const headers = part.slice(0, split).replace(/\r\n[ \t]+/g, ' ');
    const mime = header(headers, 'Content-Type').split(';')[0]!.trim().toLowerCase();
    const url = header(headers, 'Content-Location');
    if (!mime.startsWith('image/') || !url) continue;

    const body = part.slice(split + 4);
    const encoding = header(headers, 'Content-Transfer-Encoding').toLowerCase();
    let base64 = '';
    if (encoding === 'base64') base64 = body.replace(/\s+/g, '');
    else if (encoding === 'quoted-printable') base64 = bytesToBase64(decodeQuotedPrintable(body));
    if (base64) images.set(url, { mime, base64 });
  }
  return images;
}

function header(headers: string, name: string): string {
  return new RegExp(`^${name}:[ \\t]*(.*)$`, 'im').exec(headers)?.[1]?.trim() ?? '';
}

function decodeQuotedPrintable(text: string): Uint8Array {
  const plain = text
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-F]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .trimEnd();
  return Uint8Array.from(plain, (c) => c.charCodeAt(0));
}
