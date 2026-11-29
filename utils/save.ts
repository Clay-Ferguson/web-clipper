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

/** Saves one file below Downloads and resolves once it is fully written. */
export async function saveFile(path: string, data: ImageData64): Promise<void> {
  const url: string = await browser.runtime.sendMessage({ target: 'offscreen', ...data });
  const id = await browser.downloads.download({
    url,
    filename: path,
    saveAs: false,
    conflictAction: 'uniquify',
  });
  await finished(id);
}

function finished(id: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const settle = (state?: string, error?: string) => {
      if (state !== 'complete' && state !== 'interrupted') return;
      browser.downloads.onChanged.removeListener(listener);
      if (state === 'complete') resolve();
      else reject(new Error(`Chrome could not save the file (${error ?? 'unknown error'})`));
    };
    const listener = (d: { id: number; state?: { current?: string }; error?: { current?: string } }) => {
      if (d.id === id) settle(d.state?.current, d.error?.current);
    };
    browser.downloads.onChanged.addListener(listener);
    // It may have finished before we started listening.
    void browser.downloads.search({ id }).then(([item]) => settle(item?.state, item?.error));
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
