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

/** Handed back instead when the script fails, since Chrome does not pass on what a script throws. */
export interface ClipFailure {
  message: string;
  /** The stack trace and anything else known about the error. */
  details: string;
}

declare global {
  /**
   * Set by the background worker before it injects clip.js, which cannot be given
   * arguments: the addresses already linked in the file that is appended to.
   */
  var webClipperLinkedUrls: string[] | undefined;
  /** Set along with it: whether the Markdown gets images. */
  var webClipperSeparateImages: boolean | undefined;
}

/** What was saved, for the message shown to the user. */
export interface SaveReport {
  /** Path of the Markdown file, relative to Downloads. */
  path: string;
  /** Things that went wrong even though the file was written. */
  warnings: string[];
  /** The errors behind those warnings, for the error file. */
  errors: unknown[];
}

export interface ImageData64 {
  mime: string;
  base64: string;
}

export function imageToken(nonce: string, index: number): string {
  return `webclip-${nonce}-${index}-image`;
}
