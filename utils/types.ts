/** An image found in the selection, as seen by the page. */
export interface ClipImage {
  /** URLs Chrome may have filed the in-memory copy under, best first. */
  memoryUrls: string[];
  /** Where to download the image from if it is not in memory. */
  url: string;
}

/** What the injected script hands back to the background worker. */
export interface ClipResult {
  /** Contains `imageToken(nonce, index)` wherever an image link belongs. */
  markdown: string;
  nonce: string;
  images: ClipImage[];
}

/** What was saved, for the message shown to the user. */
export interface SaveReport {
  /** Path of the Markdown file, relative to Downloads. */
  path: string;
  /** Things that went wrong even though the file was written. */
  warnings: string[];
}

export interface ImageData64 {
  mime: string;
  base64: string;
}

export function imageToken(nonce: string, index: number): string {
  return `webclip-${nonce}-${index}-image`;
}
