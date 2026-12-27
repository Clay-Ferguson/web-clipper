import { bytesToBase64 } from './base64';
import type { ClipImage, ImageData64 } from './types';

export type ImageSource = 'inline' | 'memory' | 'download' | 'unavailable';

export interface ResolvedImage {
  source: ImageSource;
  data: ImageData64 | null;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
};

/** Uses the copy the browser already has, and only otherwise downloads it once. */
export async function resolveImage(
  image: ClipImage,
  memory: Map<string, ImageData64>,
  pageUrl: string,
): Promise<ResolvedImage> {
  if (image.url.startsWith('data:')) {
    const data = await download(image.url, 'omit');
    return { source: data ? 'inline' : 'unavailable', data };
  }
  for (const url of image.memoryUrls) {
    const data = memory.get(url) ?? memory.get(url.split('#')[0]!);
    if (data && extensionFor(data)) return { source: 'memory', data };
  }
  if (/^https?:/.test(image.url)) {
    // Extension requests carry cookies even across sites, so a page must not be
    // able to make us send them anywhere but back to itself.
    const credentials = sameOrigin(image.url, pageUrl) ? 'include' : 'omit';
    const data = await download(image.url, credentials);
    if (data) return { source: 'download', data };
  }
  return { source: 'unavailable', data: null };
}

async function download(url: string, credentials: RequestCredentials): Promise<ImageData64 | null> {
  try {
    const response = await fetch(url, {
      credentials,
      cache: 'force-cache',
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const declared = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const mime = sniff(bytes) ?? declared;
    return EXTENSIONS[mime] ? { mime, base64: bytesToBase64(bytes) } : null;
  } catch {
    return null;
  }
}

export function extensionFor(data: ImageData64): string | undefined {
  return EXTENSIONS[data.mime];
}

/** SHA-256 of the image's bytes, the same as `sha256sum` gives for the saved file. */
export async function hashImage(data: ImageData64): Promise<string> {
  const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Servers often mislabel images, so trust the content over the header. */
export function sniff(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 12) === 'ftypavif') return 'image/avif';
  return null;
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
