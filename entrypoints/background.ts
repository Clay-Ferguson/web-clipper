import { dropUnusedImages } from '@/utils/assemble';
import { bytesToBase64 } from '@/utils/base64';
import {
  appendedText,
  appendToLastClip,
  requireLastClip,
  rewriteLastClip,
  saveEntirePage,
  writeNewClip,
} from '@/utils/clip-writer';
import { saveErrorFile } from '@/utils/error-report';
import { errorMessage, notWritten, wrapError } from '@/utils/errors';
import { showEditor, type EditorMessage, type EditorRequest, type IconPixels, type IncludePageMessage } from '@/utils/editor';
import { resolveImage, type ResolvedImage } from '@/utils/images';
import { linkedUrls } from '@/utils/links';
import { readMhtmlImages } from '@/utils/mhtml';
import { clipHeader, displayDate, timestamp } from '@/utils/naming';
import { getLastClip } from '@/utils/last-clip';
import { fileExists, showDownloadUi, withSaving } from '@/utils/save';
import { getFolder, getIncludePage, setIncludePage } from '@/utils/settings';
import { showToast, type ToastKind } from '@/utils/toast';
import type { ClipDraft, ClipFailure, ClipImage, ClipResult, ImageData64, SaveReport } from '@/utils/types';

type Tab = { id?: number; url?: string };
type DraftMessage = Extract<EditorMessage, { type: 'save-draft' }>;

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
  /** Null if nothing is saved yet, because the editor was opened first. */
  work: () => Promise<SaveReport | null>;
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
    else {
      // Asked right away and not in the queue, by when the page may have been reloaded.
      const clicked = documentId(tab.id);
      enqueue(() => run(tab, info.menuItemId === 'append-to-last-clip' ? 'append' : 'new', clicked));
    }
  });
  browser.action.onClicked.addListener((tab) => enqueue(() => openEditor(tab)));
  browser.runtime.onMessage.addListener((message: EditorMessage | IncludePageMessage, sender) => {
    if (sender.id !== browser.runtime.id || message?.target !== 'background') return;
    const tab = sender.tab ?? {};
    if (message.type === 'save-last-clip') enqueue(() => saveEdit(tab, message.markdown, message.downloadId));
    else if (message.type === 'save-draft') {
      enqueue(() => saveDraft(tab, message));
    } else if (message.type === 'set-include-page') {
      // Not in the queue, so that it does not wait for a clip that is being saved.
      void setIncludePage(message.includePage).catch((error) => {
        console.warn('[Web Clipper] checkbox not remembered', error);
      });
    }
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

/** Shows the clip in the editor. Nothing is saved until Save is clicked there, see `saveDraft`. */
async function run(tab: Tab, mode: ClipDraft['mode'], clicked: Promise<string | null>): Promise<void> {
  const date = await uniqueSecond();
  await save({
    ...clipJob(mode, timestamp(date)),
    tab,
    work: async () => {
      await clipTab(tab, mode, date, clicked);
      return null;
    },
  });
}

/** Saves a clip with the text as it was in the editor. */
async function saveDraft(tab: Tab, message: DraftMessage): Promise<void> {
  const { draft } = message;
  await save({
    ...clipJob(draft.mode, draft.name),
    tab: { id: tab.id, url: draft.url },
    work: () => writeDraft(tab, message),
  });
}

function clipJob(mode: ClipDraft['mode'], name: string): Pick<SaveJob, 'action' | 'done' | 'failed' | 'path'> {
  const append = mode === 'append';
  return {
    action: append ? 'Markdown: Append to Last Clip' : 'Markdown: New Clip',
    done: append ? 'Appended to' : 'Saved to',
    failed: append ? 'Could not append' : 'Could not save the clip',
    path: () => (append ? lastClipPath() : newPath(name)),
  };
}

/** Saves the page as an MHTML file and nothing else. The last clip stays the one to append to. */
async function savePage(tab: Tab): Promise<void> {
  const date = await uniqueSecond();
  await save({
    action: 'MHTML: Save Entire Page',
    tab,
    done: 'Saved to',
    failed: 'Could not save the page',
    path: () => newPath(timestamp(date)),
    work: async () => {
      if (tab.id === undefined) throw new Error('No page to save.');
      const folder = await getFolder();
      const page = await capturePage(tab.id).catch((error) => {
        throw notWritten(`${folder}/${timestamp(date)}.mhtml`, error);
      });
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
    if (!report) return;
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

async function newPath(name: string): Promise<string> {
  return `${await getFolder()}/${name}`;
}

/** Next to the last clip, unless that is gone: its folder must not come back just for an error file. */
async function lastClipPath(): Promise<string> {
  const last = await getLastClip();
  if (!last || !(await fileExists(last.downloadId))) return newPath(timestamp(await uniqueSecond()));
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
    const last = await requireLastClip('There is no clip to edit yet.');
    await injectEditor(tab.id, last.file, last.markdown, { type: 'save-last-clip', downloadId: last.downloadId });
  } catch (error) {
    console.error('[Web Clipper]', error);
    await showResult(tab.id, 'error', 'Could not open the editor', [errorMessage(error)]);
  }
}

async function injectEditor(
  tabId: number,
  file: string,
  markdown: string,
  request: EditorRequest,
  includePage = false,
): Promise<void> {
  await browser.scripting
    .executeScript({
      target: { tabId },
      injectImmediately: true,
      func: showEditor,
      args: [file, markdown, request, await loadIcon(), includePage],
    })
    .catch((error) => {
      throw wrapError('Chrome could not show the editor on this page', error);
    });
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

/** Reads the selection and shows the whole text of the file it would become, for an append with the earlier clips. */
async function clipTab(
  tab: Tab,
  mode: ClipDraft['mode'],
  date: Date,
  clicked: Promise<string | null>,
): Promise<void> {
  if (tab.id === undefined) throw new Error('No page to clip.');
  const tabId = tab.id;
  const last = mode === 'append' ? await requireLastClip('There is no clip to append to yet.') : null;
  // Taken from the text itself, so that a link removed in the editor no longer counts.
  const linked = last ? linkedUrls(last.markdown) : [];
  const { markdown, nonce, images } = await readSelection(tabId, linked).catch(async (error) => {
    // Some pages reload themselves every few minutes, which also clears the selection.
    const before = await clicked;
    if (!before || (await documentId(tabId)) === before) throw error;
    throw new Error('The page was reloaded or left before the selection could be read. Select it again.', { cause: error });
  });
  const url = tab.url ?? '';
  const name = timestamp(date);
  const text = last ? appendedText(last, markdown, url) : clipHeader(url, date) + markdown;
  const draft: ClipDraft = { mode, url, name, nonce, images, downloadId: last?.downloadId };
  await injectEditor(tabId, last?.file ?? `${name}.md`, text, { type: 'save-draft', draft }, await getIncludePage());
}

/** Saves the text from the editor, which has closed by now, with its images, and a copy of the page if that was checked. */
async function writeDraft(
  tab: Tab,
  { markdown, draft, includePage }: DraftMessage,
): Promise<SaveReport> {
  if (tab.id === undefined) throw new Error('No page to clip.');
  const tabId = tab.id;
  const { url, name, nonce, downloadId } = draft;
  const clip = dropUnusedImages({ markdown, nonce, images: draft.images });

  // The Markdown matters most, so it is saved even without the page copy.
  let captured: Uint8Array | null = null;
  let page: ImageData64 | Error | null = null;
  // Images are taken from the capture too, so they need one even if the page itself is not saved.
  if (includePage || clip.images.length) {
    try {
      captured = await capturePage(tabId);
      if (includePage) page = mhtmlFile(captured);
    } catch (error) {
      console.warn('[Web Clipper] page not captured', error);
      // Without a page copy to save, nothing is lost: the images are downloaded instead.
      if (includePage) page = error instanceof Error ? error : new Error(errorMessage(error));
    }
  }
  const resolved = await resolveImages(clip.images, captured, url);
  return withSaving(async () => {
    if (downloadId !== undefined) return appendToLastClip(clip, resolved, downloadId, url, page);
    return writeNewClip(clip, resolved, await getFolder(), name, url, page);
  });
}

/** Chrome's id for the page in the tab, which changes when it is reloaded. Null if Chrome does not say. */
async function documentId(tabId: number | undefined): Promise<string | null> {
  if (tabId === undefined) return null;
  try {
    const [page] = await browser.scripting.executeScript({ target: { tabId }, injectImmediately: true, func: () => true });
    return page?.documentId ?? null;
  } catch {
    return null;
  }
}

/**
 * Everything is injected immediately. Chrome otherwise waits for each frame to load first,
 * so a single ad that never does would hold up the clip, and all after it, without a word.
 */
async function readSelection(tabId: number, linked: string[]): Promise<ClipResult> {
  // Cheap check in every frame, so the converter is injected into one frame only.
  const probes = await browser.scripting
    .executeScript({
      target: { tabId, allFrames: true },
      injectImmediately: true,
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
    injectImmediately: true,
    func: (urls: string[]) => {
      globalThis.webClipperLinkedUrls = urls;
    },
    args: [linked],
  });
  const [injection] = await browser.scripting.executeScript({
    target: { tabId, frameIds: [frame.frameId] },
    injectImmediately: true,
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

/** How long to wait before each new attempt at a capture that got lost. */
const CAPTURE_RETRY_MS = [100, 300, 1000];

/** The whole page as an MHTML file, exactly as Chrome writes it. */
async function capturePage(tabId: number): Promise<Uint8Array> {
  // The message about an earlier clip is not part of the page.
  await browser.scripting
    .executeScript({
      target: { tabId },
      injectImmediately: true,
      func: () => document.getElementById('web-clipper-toast')?.remove(),
    })
    .catch(() => {});
  for (let attempt = 0; ; attempt++) {
    let blob: Blob | undefined;
    try {
      blob = await browser.pageCapture.saveAsMHTML({ tabId });
    } catch (error) {
      throw wrapError('Chrome could not capture this page', error);
    }
    if (!blob?.size) throw new Error(`Chrome could not capture this page: it returned ${blob ? 'an empty file' : 'nothing'}.`);
    try {
      return new Uint8Array(await blob.arrayBuffer());
    } catch (error) {
      // Chrome hands over the capture as a temporary file of its own, which is sometimes gone before
      // it can be read: about one time in three for the first capture after the worker started.
      // That file does not come back, but a new capture works.
      const wait = CAPTURE_RETRY_MS[attempt];
      if (wait === undefined) {
        throw wrapError(`Chrome captured this page ${attempt + 1} times, but its temporary file could not be read`, error);
      }
      console.warn('[Web Clipper] capture not readable, trying again', error);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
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
