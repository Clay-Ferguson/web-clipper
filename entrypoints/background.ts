import { appendToLastClip, writeNewClip } from '@/utils/clip-writer';
import { resolveImage, type ResolvedImage } from '@/utils/images';
import { readMhtmlImages } from '@/utils/mhtml';
import { clipHeader, timestamp } from '@/utils/naming';
import { showDownloadUi, withSaving } from '@/utils/save';
import { getFolder } from '@/utils/settings';
import { showToast, type ToastKind } from '@/utils/toast';
import type { ClipImage, ClipResult, ImageData64, SaveReport } from '@/utils/types';

type Mode = 'new' | 'append';
type Tab = { id?: number; url?: string };

const DEFAULT_TITLE = 'Clip to Markdown';

export default defineBackground(() => {
  // In case the worker was stopped halfway through a clip.
  void showDownloadUi(true);

  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.removeAll(() => {
      browser.contextMenus.create({
        id: 'clip-selection',
        title: 'Clip to Markdown',
        contexts: ['selection'],
      });
      browser.contextMenus.create({
        id: 'append-to-last-clip',
        title: 'Append to last Clip',
        contexts: ['selection'],
      });
    });
  });
  // The keyboard shortcut (_execute_action) arrives here too.
  browser.action.onClicked.addListener((tab) => enqueue(tab, 'new'));
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (tab) enqueue(tab, info.menuItemId === 'append-to-last-clip' ? 'append' : 'new');
  });
});

let queue: Promise<void> = Promise.resolve();

/** One clip at a time: each gets its own timestamp, and appends cannot overtake each other. */
function enqueue(tab: Tab, mode: Mode): void {
  queue = queue.then(() => run(tab, mode));
}

async function run(tab: Tab, mode: Mode): Promise<void> {
  try {
    const { path, warnings } = await clipTab(tab, mode);
    const title = `${mode === 'append' ? 'Appended to' : 'Saved to'} Downloads/${path}`;
    if (warnings.length) await showResult(tab.id, 'warning', title, warnings);
    else await showResult(tab.id, 'success', title);
  } catch (error) {
    console.error('[Web Clipper]', error);
    const message = error instanceof Error ? error.message : String(error);
    await showResult(tab.id, 'error', mode === 'append' ? 'Could not append' : 'Could not save the clip', [message]);
  }
}

async function clipTab(tab: Tab, mode: Mode): Promise<SaveReport> {
  if (tab.id === undefined) throw new Error('No page to clip.');
  const tabId = tab.id;
  const clip = await readSelection(tabId);
  const url = tab.url ?? '';

  const resolved = await resolveImages(clip.images, tabId, url);
  if (mode === 'append') {
    return withSaving(() => appendToLastClip(clip, resolved));
  }
  const folder = await getFolder();
  const date = await uniqueSecond();
  const header = clipHeader(url, date);
  return withSaving(() => writeNewClip(clip, resolved, folder, timestamp(date), header));
}

async function readSelection(tabId: number): Promise<ClipResult> {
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
    .catch(() => {
      throw new Error('Chrome does not allow extensions to read this page.');
    });
  const found = probes.filter((p) => p.result);
  const frame = found.find((p) => p.result!.focused) ?? found[0];
  if (!frame) throw new Error('Nothing is selected.');

  const [injection] = await browser.scripting.executeScript({
    target: { tabId, frameIds: [frame.frameId] },
    files: ['/clip.js'],
  });
  const result = injection?.result as ClipResult | null | undefined;
  if (!result) throw new Error('Nothing is selected.');
  return result;
}

async function resolveImages(images: ClipImage[], tabId: number, pageUrl: string): Promise<ResolvedImage[]> {
  if (images.length === 0) return [];
  const memory = await readMemory(tabId);
  const resolved = await Promise.all(images.map((image) => resolveImage(image, memory, pageUrl)));
  console.table(resolved.map((r, i) => ({ source: r.source, type: r.data?.mime, url: images[i]!.url.slice(0, 120) })));
  return resolved;
}

async function readMemory(tabId: number): Promise<Map<string, ImageData64>> {
  try {
    const blob = await browser.pageCapture.saveAsMHTML({ tabId });
    const images = blob ? readMhtmlImages(new Uint8Array(await blob.arrayBuffer())) : new Map();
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
  setTimeout(() => void browser.action.setBadgeText({ tabId, text: '' }).catch(() => {}), 4000);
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
