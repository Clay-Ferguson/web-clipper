import { appendToLastClip, writeNewClip } from '@/utils/clip-writer';
import { resolveImage, type ResolvedImage } from '@/utils/images';
import { readMhtmlImages } from '@/utils/mhtml';
import { clipHeader, timestamp } from '@/utils/naming';
import { showDownloadUi, withSaving } from '@/utils/save';
import { getFolder } from '@/utils/settings';
import type { ClipImage, ClipResult, ImageData64 } from '@/utils/types';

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
    await clipTab(tab, mode);
    await showResult(tab.id, '✓', '#2e7d32', DEFAULT_TITLE);
  } catch (error) {
    console.error('[Web Clipper]', error);
    const message = error instanceof Error ? error.message : String(error);
    await showResult(tab.id, '!', '#c62828', `Web Clipper: ${message}`);
  }
}

async function clipTab(tab: Tab, mode: Mode): Promise<void> {
  if (tab.id === undefined) throw new Error('No page to clip.');
  const tabId = tab.id;
  const clip = await readSelection(tabId);
  const url = tab.url ?? '';

  const resolved = await resolveImages(clip.images, tabId, url);
  if (mode === 'append') {
    await withSaving(() => appendToLastClip(clip, resolved));
    return;
  }
  const folder = await getFolder();
  const date = await uniqueSecond();
  const header = clipHeader(url, date);
  await withSaving(() => writeNewClip(clip, resolved, folder, timestamp(date), header));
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

async function showResult(tabId: number | undefined, text: string, color: string, title: string): Promise<void> {
  // The tab may have been closed in the meantime.
  await Promise.all([
    browser.action.setBadgeBackgroundColor({ tabId, color }),
    browser.action.setBadgeTextColor({ tabId, color: '#ffffff' }),
    browser.action.setBadgeText({ tabId, text }),
    browser.action.setTitle({ tabId, title }),
  ]).catch(() => {});
  setTimeout(() => void browser.action.setBadgeText({ tabId, text: '' }).catch(() => {}), 4000);
}
