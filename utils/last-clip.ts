/**
 * What the extension remembers about the file it last created or appended to.
 * The text is kept because extensions cannot read files back or append to them:
 * the only way to add to a file is to write it again in full.
 */
export interface LastClip {
  /** Folder of the Markdown file, relative to Downloads. */
  dir: string;
  /** Name of the Markdown file, such as "2026-11-29--15-04-05.md". */
  file: string;
  /** True once the file has a folder of its own, which it needs to have images. */
  ownFolder: boolean;
  markdown: string;
  /** Number for the next image, so that appended images do not reuse a name. */
  nextImage: number;
  /** Chrome's id of the download that wrote the file. */
  downloadId: number;
}

const KEY = 'lastClip';

export async function getLastClip(): Promise<LastClip | null> {
  const stored = await browser.storage.local.get(KEY);
  return (stored[KEY] as LastClip | undefined) ?? null;
}

export async function setLastClip(clip: LastClip): Promise<void> {
  try {
    await browser.storage.local.set({ [KEY]: clip });
  } catch (error) {
    // An outdated record would make the next append overwrite what was just saved.
    await browser.storage.local.remove(KEY);
    throw new Error(`Saved, but this clip cannot be appended to (${error instanceof Error ? error.message : error})`);
  }
}
