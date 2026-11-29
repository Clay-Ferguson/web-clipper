import { linkImages } from '@/utils/assemble';
import { textToBase64 } from '@/utils/base64';
import { extensionFor, resolveImage, type ResolvedImage } from '@/utils/images';
import { readMhtmlImages } from '@/utils/mhtml';
import { clipName, frontMatter, timestamp } from '@/utils/naming';
import { saveFile, showDownloadUi, withSaving } from '@/utils/save';
import { getFolder } from '@/utils/settings';
import type { ClipImage, ClipResult, ImageData64 } from '@/utils/types';

type Tab = { id?: number; url?: string; title?: string };

const DEFAULT_TITLE = 'Clip selection to Markdown';

export default defineBackground(() => {
  // In case the worker was stopped halfway through a clip.
  void showDownloadUi(true);

  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.removeAll(() => {
      browser.contextMenus.create({
        id: 'clip-selection',
        title: 'Clip selection to Markdown',
        contexts: ['selection'],
      });
    });
  });
  // The keyboard shortcut (_execute_action) arrives here too.
  browser.action.onClicked.addListener(enqueue);
  browser.contextMenus.onClicked.addListener((_info, tab) => {
    if (tab) enqueue(tab);
  });
});

let queue: Promise<void> = Promise.resolve();

/** One clip at a time, so that each gets its own timestamp. */
function enqueue(tab: Tab): void {
  queue = queue.then(() => run(tab));
}

async function run(tab: Tab): Promise<void> {
  try {
    await clipTab(tab);
    await showResult(tab.id, '✓', '#2e7d32', DEFAULT_TITLE);
  } catch (error) {
    console.error('[Web Clipper]', error);
    const message = error instanceof Error ? error.message : String(error);
    await showResult(tab.id, '!', '#c62828', `Web Clipper: ${message}`);
  }
}

async function clipTab(tab: Tab): Promise<void> {
  if (tab.id === undefined) throw new Error('No page to clip.');
  const tabId = tab.id;
  const clip = await readSelection(tabId);
  const title = tab.title ?? '';
  const url = tab.url ?? '';

  const resolved = await resolveImages(clip.images, tabId, url);
  const folder = await getFolder();
  const date = await uniqueSecond();
  const name = clipName(date, title);

  await withSaving(async () => {
    const targets = await Promise.all(
      clip.images.map(async (image, i) => {
        const data = resolved[i]!.data;
        const file = data && `image-${String(i + 1).padStart(2, '0')}.${extensionFor(data)}`;
        if (data && file) {
          try {
            await saveFile(`${folder}/${name}/${file}`, data);
            return { link: file, saved: true };
          } catch (error) {
            console.warn('[Web Clipper] image not saved', image.url, error);
          }
        }
        return { link: /^https?:/.test(image.url) ? image.url : null, saved: false };
      }),
    );

    const body = linkImages(clip.markdown, clip.nonce, targets.map((t) => t.link));
    const markdown = frontMatter(title, url, date) + body;
    const path = targets.some((t) => t.saved) ? `${folder}/${name}/${name}.md` : `${folder}/${name}.md`;
    await saveFile(path, { mime: 'text/markdown', base64: textToBase64(markdown) });
  });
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
