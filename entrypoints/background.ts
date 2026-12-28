import { bytesToBase64 } from '@/utils/base64';
import { appendToLastClip, rewriteLastClip, saveEntirePage, writeNewClip } from '@/utils/clip-writer';
import { saveErrorFile } from '@/utils/error-report';
import { errorMessage, wrapError } from '@/utils/errors';
import { showEditor, type IconPixels, type SaveLastClipMessage } from '@/utils/editor';
import { resolveImage, type ResolvedImage } from '@/utils/images';
import { linkedUrls } from '@/utils/links';
import { readMhtmlImages } from '@/utils/mhtml';
import { clipHeader, displayDate, timestamp } from '@/utils/naming';
import { getLastClip } from '@/utils/last-clip';
import { fileExists, showDownloadUi, withSaving } from '@/utils/save';
import { getFolder, getSeparateImages } from '@/utils/settings';
import { showToast, type ToastKind } from '@/utils/toast';
import type { ClipFailure, ClipImage, ClipResult, ImageData64, SaveReport } from '@/utils/types';

type Mode = 'new' | 'append';
type Tab = { id?: number; url?: string };

interface SaveJob {
  /** The menu item or button, for the error file. */
  action: string;
  tab: Tab;
  /** Starts the message when it worked, before the path. */
  done: string;
  /** Title of the message when it did not. */
  failed: string;
  /** Path of the file being saved, without extension. Only used if it was not saved. */
  path: () => Promise<string>;
  work: () => Promise<SaveReport>;
}

const DEFAULT_TITLE = 'Markdown: Edit Last Clip';

export default defineBackground(() => {
  // In case the worker was stopped halfway through a clip.
  void showDownloadUi(true);

  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.removeAll(() => {
      browser.contextMenus.create({
        id: 'clip-selection',
        title: 'Markdown: New Clip',
        contexts: ['selection'],
      });
      browser.contextMenus.create({
        id: 'append-to-last-clip',
        title: 'Markdown: Append to Last Clip',
        contexts: ['selection'],
      });
      browser.contextMenus.create({
        id: 'edit-last-clip',
        title: 'Markdown: Edit Last Clip',
        contexts: ['all'],
      });
      // These need no selection, so they are offered wherever the page is right-clicked.
      browser.contextMenus.create({
        id: 'save-entire-page',
        title: 'MHTML: Save Entire Page',
        contexts: ['all'],
      });
    });
  });
  // The context menu is the only way to clip; the toolbar icon opens the editor too.
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab) return;
    if (info.menuItemId === 'edit-last-clip') enqueue(() => openEditor(tab));
    else if (info.menuItemId === 'save-entire-page') enqueue(() => savePage(tab));
    else enqueue(() => run(tab, info.menuItemId === 'append-to-last-clip' ? 'append' : 'new'));
  });
  browser.action.onClicked.addListener((tab) => enqueue(() => openEditor(tab)));
  browser.runtime.onMessage.addListener((message: SaveLastClipMessage, sender) => {
    if (sender.id !== browser.runtime.id || message?.target !== 'background') return;
    if (message.type !== 'save-last-clip') return;
    enqueue(() => saveEdit(sender.tab ?? {}, message.markdown, message.downloadId));
  });
});

let queue: Promise<void> = Promise.resolve();

/**
 * One job at a time: each clip gets its own timestamp, appends cannot overtake
 * each other, and the editor never opens or saves halfway through an append.
 */
function enqueue(job: () => Promise<void>): void {
  queue = queue.then(job);
}

async function run(tab: Tab, mode: Mode): Promise<void> {
  const append = mode === 'append';
  const date = await uniqueSecond();
  await save({
    action: append ? 'Markdown: Append to Last Clip' : 'Markdown: New Clip',
    tab,
    done: append ? 'Appended to' : 'Saved to',
    failed: append ? 'Could not append' : 'Could not save the clip',
    path: () => (append ? lastClipPath() : newPath(date)),
    work: () => clipTab(tab, mode, date),
  });
}

/** Saves the page as an MHTML file and nothing else. The last clip stays the one to append to. */
async function savePage(tab: Tab): Promise<void> {
  const date = await uniqueSecond();
  await save({
    action: 'MHTML: Save Entire Page',
    tab,
    done: 'Saved to',
    failed: 'Could not save the page',
    path: () => newPath(date),
    work: async () => {
      if (tab.id === undefined) throw new Error('No page to save.');
      const page = await capturePage(tab.id);
      const folder = await getFolder();
      return withSaving(() => saveEntirePage(mhtmlFile(page), folder, timestamp(date)));
    },
  });
}

/** Does the work and shows how it went. Anything that went wrong is also written to a file, in full. */
async function save({ action, tab, done, failed, path, work }: SaveJob): Promise<void> {
  const started = new Date();
  const context = (result: string) => () => errorContext(action, tab, started, result);
  try {
    const report = await work();
    const title = `${done} Downloads/${report.path}`;
    const details = [...report.warnings];
    if (report.errors.length) {
      const saved = report.path.replace(/\.(md|mhtml)$/, '');
      details.push(await saveErrorFile(async () => saved, context(title), report.errors));
    }
    await showResult(tab.id, details.length ? 'warning' : 'success', title, details);
  } catch (error) {
    console.error('[Web Clipper]', error);
    const file = await saveErrorFile(path, context(failed), [error]);
    await showResult(tab.id, 'error', failed, [errorMessage(error), file]);
  }
}

async function newPath(date: Date): Promise<string> {
  return `${await getFolder()}/${timestamp(date)}`;
}

/** Next to the last clip, unless that is gone: its folder must not come back just for an error file. */
async function lastClipPath(): Promise<string> {
  const last = await getLastClip();
  if (!last || !(await fileExists(last.downloadId))) return newPath(await uniqueSecond());
  return `${last.dir}/${last.file.replace(/\.md$/, '')}`;
}

/** What was going on, since the error itself often says little. */
async function errorContext(action: string, tab: Tab, started: Date, result: string): Promise<Record<string, string>> {
  const failed = new Date();
  // The page may have been closed, reloaded or left since the click.
  const now = await browser.tabs
    .get(tab.id ?? -1)
    .then((t) => `${t.url ?? 'unknown address'} (status: ${t.status}, discarded: ${t.discarded}, active: ${t.active})`)
    .catch((error) => `not available (${errorMessage(error)})`);
  return {
    Action: action,
    Result: result,
    Started: displayDate(started),
    Reported: `${displayDate(failed)} (${((failed.getTime() - started.getTime()) / 1000).toFixed(1)} seconds later)`,
    'Page when clicked': tab.url ?? 'unknown address',
    'Page when reported': now,
    Extension: `Web Clipper ${browser.runtime.getManifest().version}`,
    Browser: navigator.userAgent,
  };
}

/** Shows the last clip in a dialog over the page. Saving comes back as a message. */
async function openEditor(tab: Tab): Promise<void> {
  try {
    if (tab.id === undefined) throw new Error('No page to show the editor on.');
    const last = await getLastClip();
    if (!last) throw new Error('There is no clip to edit yet.');
    if (!(await fileExists(last.downloadId))) {
      throw new Error('The last clip was moved or deleted. Save a new clip first.');
    }
    await browser.scripting
      .executeScript({
        target: { tabId: tab.id },
        func: showEditor,
        args: [last.file, last.markdown, last.downloadId, await loadIcon()],
      })
      .catch((error) => {
        throw wrapError('Chrome could not show the editor on this page', error);
      });
  } catch (error) {
    console.error('[Web Clipper]', error);
    await showResult(tab.id, 'error', 'Could not open the editor', [errorMessage(error)]);
  }
}

let icon: Promise<IconPixels | null> | undefined;

/** Read once per worker; the editor shows the dialog without it if this fails. */
function loadIcon(): Promise<IconPixels | null> {
  icon ??= (async () => {
    const response = await fetch(browser.runtime.getURL('/icon/48.png'));
    const bitmap = await createImageBitmap(await response.blob());
    const size = bitmap.width;
    const context = new OffscreenCanvas(size, size).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    return { size, pixels: Array.from(context.getImageData(0, 0, size, size).data) };
  })().catch((error) => {
    console.warn('[Web Clipper] icon not loaded', error);
    icon = undefined;
    return null;
  });
  return icon;
}

async function saveEdit(tab: Tab, markdown: string, downloadId: number): Promise<void> {
  await save({
    action: 'Save in the editor',
    tab,
    done: 'Saved to',
    failed: 'Could not save the clip',
    path: lastClipPath,
    work: () => withSaving(() => rewriteLastClip(markdown, downloadId)),
  });
}

async function clipTab(tab: Tab, mode: Mode, date: Date): Promise<SaveReport> {
  if (tab.id === undefined) throw new Error('No page to clip.');
  const tabId = tab.id;
  // Taken from the text itself, so that a link removed in the editor no longer counts.
  const linked = mode === 'append' ? linkedUrls((await getLastClip())?.markdown ?? '') : [];
  const clip = await readSelection(tabId, linked, await getSeparateImages());
  const url = tab.url ?? '';

  // The Markdown matters most, so it is saved even without the page copy.
  let captured: Uint8Array | null = null;
  let captureError: Error | undefined;
  try {
    captured = await capturePage(tabId);
  } catch (error) {
    console.warn('[Web Clipper] page not captured', error);
    captureError = wrapError('Page copy not saved', error);
  }
  const resolved = await resolveImages(clip.images, captured, url);
  const page = captured && mhtmlFile(captured);
  const report = await withSaving(async () => {
    if (mode === 'append') return appendToLastClip(clip, resolved, url, page);
    const folder = await getFolder();
    return writeNewClip(clip, resolved, folder, timestamp(date), clipHeader(url, date), url, page);
  });
  if (captureError) {
    report.warnings.push(captureError.message);
    report.errors.push(captureError);
  }
  return report;
}

async function readSelection(tabId: number, linked: string[], separateImages: boolean): Promise<ClipResult> {
  // Cheap check in every frame, so the converter is injected into one frame only.
  const probes = await browser.scripting
    .executeScript({
      target: { tabId, allFrames: true },
      func: () => {
        const el = document.activeElement;
        const isField = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
        const field = isField && el.selectionStart !== el.selectionEnd;
        const selection = window.getSelection();
        const page = !!selection && !selection.isCollapsed;
        return field || page ? { focused: document.hasFocus() } : null;
      },
    })
    .catch((error) => {
      throw wrapError('Chrome could not read this page', error);
    });
  const found = probes.filter((p) => p.result);
  const frame = found.find((p) => p.result!.focused) ?? found[0];
  if (!frame) throw new Error('Nothing is selected.');

  // Always set, since an earlier clip of the same page may have left its own list.
  await browser.scripting.executeScript({
    target: { tabId, frameIds: [frame.frameId] },
    func: (urls: string[], images: boolean) => {
      globalThis.webClipperLinkedUrls = urls;
      globalThis.webClipperSeparateImages = images;
    },
    args: [linked, separateImages],
  });
  const [injection] = await browser.scripting.executeScript({
    target: { tabId, frameIds: [frame.frameId] },
    files: ['/clip.js'],
  });
  const result = injection?.result as ClipResult | ClipFailure | null | undefined;
  if (!result) throw new Error('Nothing is selected.');
  if ('details' in result) {
    throw new Error(`The selection could not be converted: ${result.message}`, { cause: result.details });
  }
  return result;
}

async function resolveImages(
  images: ClipImage[],
  page: Uint8Array | null,
  pageUrl: string,
): Promise<ResolvedImage[]> {
  if (images.length === 0) return [];
  const memory = page ? readMemory(page) : new Map<string, ImageData64>();
  const resolved = await Promise.all(images.map((image) => resolveImage(image, memory, pageUrl)));
  console.table(resolved.map((r, i) => ({ source: r.source, type: r.data?.mime, url: images[i]!.url.slice(0, 120) })));
  return resolved;
}

/** The whole page as an MHTML file, exactly as Chrome writes it. */
async function capturePage(tabId: number): Promise<Uint8Array> {
  // The message about an earlier clip is not part of the page.
  await browser.scripting
    .executeScript({ target: { tabId }, func: () => document.getElementById('web-clipper-toast')?.remove() })
    .catch(() => {});
  let blob: Blob | undefined;
  try {
    blob = await browser.pageCapture.saveAsMHTML({ tabId });
  } catch (error) {
    throw wrapError('Chrome could not capture this page', error);
  }
  if (!blob?.size) throw new Error(`Chrome could not capture this page: it returned ${blob ? 'an empty file' : 'nothing'}.`);
  return new Uint8Array(await blob.arrayBuffer());
}

function mhtmlFile(page: Uint8Array): ImageData64 {
  return { mime: 'multipart/related', base64: bytesToBase64(page) };
}

/** Images that are not found here are downloaded instead. */
function readMemory(page: Uint8Array): Map<string, ImageData64> {
  try {
    const images = readMhtmlImages(page);
    console.info(`[Web Clipper] ${images.size} image(s) found in browser memory`);
    return images;
  } catch (error) {
    console.warn('[Web Clipper] browser memory not readable, images will be downloaded', error);
    return new Map();
  }
}

let lastStamp = '';

async function uniqueSecond(): Promise<Date> {
  let date = new Date();
  while (timestamp(date) === lastStamp) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    date = new Date();
  }
  lastStamp = timestamp(date);
  return date;
}

const BADGES: Record<ToastKind, { text: string; color: string }> = {
  success: { text: '✓', color: '#2e7d32' },
  warning: { text: '!', color: '#b26a00' },
  error: { text: '!', color: '#c62828' },
};

const BADGE_VISIBLE_MS = 12000;
const badgeTimers = new Map<number | undefined, ReturnType<typeof setTimeout>>();

/** Shows a toast in the page, and a badge for pages where Chrome does not allow one. */
async function showResult(
  tabId: number | undefined,
  kind: ToastKind,
  title: string,
  details: string[] = [],
): Promise<void> {
  if (tabId !== undefined) void toast(tabId, kind, title, details);

  const { text, color } = BADGES[kind];
  const hover = kind === 'success' ? DEFAULT_TITLE : `Web Clipper: ${[title, ...details].join('\n')}`;
  // The tab may have been closed in the meantime.
  await Promise.all([
    browser.action.setBadgeBackgroundColor({ tabId, color }),
    browser.action.setBadgeTextColor({ tabId, color: '#ffffff' }),
    browser.action.setBadgeText({ tabId, text }),
    browser.action.setTitle({ tabId, title: hover }),
  ]).catch(() => {});
  // The timer of an earlier result must not cut this one short.
  clearTimeout(badgeTimers.get(tabId));
  badgeTimers.set(
    tabId,
    setTimeout(() => {
      badgeTimers.delete(tabId);
      void browser.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    }, BADGE_VISIBLE_MS),
  );
}

/** Not awaited by the queue: a page that does not respond must not hold up the next clip. */
async function toast(tabId: number, kind: ToastKind, title: string, details: string[]): Promise<void> {
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      injectImmediately: true,
      func: showToast,
      args: [kind, title, details],
    });
  } catch (error) {
    console.info('[Web Clipper] no toast on this page', error);
  }
}
