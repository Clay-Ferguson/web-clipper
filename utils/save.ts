import { textToBase64 } from './base64';
import { notWritten } from './errors';
import type { ImageData64 } from './types';

/** Runs `work` with Chrome's download bubble hidden and the blob page open. */
export async function withSaving<T>(work: () => Promise<T>): Promise<T> {
  await showDownloadUi(false);
  try {
    await openOffscreen();
    return await work();
  } finally {
    await browser.offscreen.closeDocument().catch(() => {});
    await showDownloadUi(true);
  }
}

export async function showDownloadUi(enabled: boolean): Promise<void> {
  // Fails when another extension controls the bubble; that is harmless.
  await browser.downloads.setUiOptions({ enabled }).catch(() => {});
}

export interface SavedFile {
  id: number;
  /** The name Chrome used, which differs from the requested one if that was taken. */
  name: string;
}

/** Chrome refuses messages over 64 MiB, and base64 makes the file a third larger. */
const MAX_BASE64 = 63 * 1024 * 1024;

/** Chrome keeps such a file waiting for the user's approval, in the download bubble that is hidden. */
const HELD_BACK = new Set(['file', 'url', 'content', 'uncommon', 'host', 'unwanted']);

/** Saves one file below Downloads and resolves once it is fully written. Errors name the file. */
export async function saveFile(
  path: string,
  data: ImageData64,
  conflictAction: 'uniquify' | 'overwrite',
): Promise<SavedFile> {
  try {
    if (data.base64.length > MAX_BASE64) {
      throw new Error(`The file is too large (${Math.round((data.base64.length * 0.75) / 1024 / 1024)} MB)`);
    }
    const url: string = await browser.runtime.sendMessage({ target: 'offscreen', ...data });
    return await download(url, path, conflictAction);
  } catch (error) {
    throw notWritten(path, error);
  }
}

/**
 * Saves a short text without the blob page, so that this still works when the blob page is what failed.
 * Never overwrites an earlier file.
 */
export async function saveText(path: string, text: string): Promise<SavedFile> {
  await showDownloadUi(false);
  try {
    return await download(`data:text/plain;charset=utf-8;base64,${textToBase64(text)}`, path, 'uniquify');
  } catch (error) {
    throw notWritten(path, error);
  } finally {
    await showDownloadUi(true);
  }
}

async function download(url: string, path: string, conflictAction: 'uniquify' | 'overwrite'): Promise<SavedFile> {
  const id = await browser.downloads.download({ url, filename: path, saveAs: false, conflictAction });
  await finished(id);
  const [item] = await browser.downloads.search({ id });
  return { id, name: (item?.filename || path).split(/[\\/]/).pop()! };
}

/** False only if Chrome knows the file is gone; its download history may have been cleared. */
export async function fileExists(id: number): Promise<boolean> {
  // The first search only starts the check, and returns before it is done.
  await browser.downloads.search({ id });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const [item] = await browser.downloads.search({ id });
  return item?.exists !== false;
}

export async function removeFile(id: number): Promise<boolean> {
  try {
    await browser.downloads.removeFile(id);
    return true;
  } catch (error) {
    console.warn('[Web Clipper] file not removed', error);
    return false;
  }
}

function finished(id: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const settle = (state?: string, error?: string, danger?: string) => {
      const heldBack = state !== 'complete' && state !== 'interrupted' && HELD_BACK.has(danger ?? '');
      if (state !== 'complete' && state !== 'interrupted' && !heldBack) return;
      browser.downloads.onChanged.removeListener(listener);
      if (heldBack) {
        void browser.downloads.cancel(id).catch(() => {});
        reject(new Error('Chrome held the file back as possibly unsafe'));
      } else if (state === 'complete') resolve();
      else reject(new Error(`Chrome could not save the file (${error ?? 'unknown error'})`));
    };
    const listener = (d: {
      id: number;
      state?: { current?: string };
      error?: { current?: string };
      danger?: { current?: string };
    }) => {
      if (d.id === id) settle(d.state?.current, d.error?.current, d.danger?.current);
    };
    browser.downloads.onChanged.addListener(listener);
    // It may have finished before we started listening.
    void browser.downloads.search({ id }).then(([item]) => settle(item?.state, item?.error, item?.danger));
  });
}

async function openOffscreen(): Promise<void> {
  const open = await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (open.length) return;
  await browser.offscreen.createDocument({
    url: browser.runtime.getURL('/offscreen.html'),
    reasons: ['BLOBS'],
    justification: 'Create blob URLs for the files being saved.',
  });
}
