import { beforeEach, describe, expect, it, vi } from 'vitest';
import background from '@/entrypoints/background';
import type { EditorRequest } from '@/utils/editor';
import { imageToken } from '@/utils/types';

/** Runs the real background worker against a stand-in for Chrome. */
type Call = { func?: { name: string }; files?: string[]; args?: unknown[]; injectImmediately?: boolean };
let click: (info: object, tab: object) => void;
let send: (message: object, sender: object) => void;
let editors: [file: string, markdown: string, request: EditorRequest][];
let files: Map<string, string>;
let toasts: [kind: string, title: string, details: string[]][];
let capture: () => Promise<Blob | undefined>;
let clipResult: unknown;
let failDownloads: string | undefined;
/** Changes when the page is reloaded. */
let pageId: string;
let readPage: () => Promise<unknown>;

const tab = { id: 7, url: 'https://e.com/page' };
const event = () => ({ addListener: () => {}, removeListener: () => {} });
/** Chrome drops nulls inside the objects it hands to a page. */
const intoPage = (args: unknown[]) =>
  args.map((arg) => (arg ? JSON.parse(JSON.stringify(arg), (_, value) => value ?? undefined) : arg));
const decode = (base64: string) => new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));

beforeEach(async () => {
  files = new Map();
  toasts = [];
  editors = [];
  capture = async () => new Blob(['page']);
  clipResult = { markdown: 'text\n', nonce: 'n', images: [] };
  failDownloads = undefined;
  pageId = 'first';
  readPage = async () => clipResult;
  await browser.storage.local.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  const names: string[] = [];
  Object.assign(browser, {
    contextMenus: { onClicked: { addListener: (l: typeof click) => (click = l) } },
    pageCapture: { saveAsMHTML: () => capture() },
    offscreen: { createDocument: async () => {}, closeDocument: async () => {} },
    action: {
      onClicked: event(),
      setBadgeBackgroundColor: async () => {},
      setBadgeTextColor: async () => {},
      setBadgeText: async () => {},
      setTitle: async () => {},
    },
    scripting: {
      executeScript: async ({ func, files: scripts, args, injectImmediately }: Call) => {
        // Chrome waits for every frame to load without this, and an ad may never do so.
        if (!injectImmediately) return new Promise(() => {});
        if (func?.name === 'showToast') toasts.push(args as (typeof toasts)[number]);
        if (func?.name === 'showEditor') editors.push(intoPage(args!) as unknown as (typeof editors)[number]);
        if (scripts) return [{ result: await readPage() }];
        return [{ frameId: 0, documentId: pageId, result: { focused: true } }];
      },
    },
    downloads: {
      setUiOptions: async () => {},
      download: async ({ url, filename }: { url: string; filename: string }) => {
        if (failDownloads && filename.endsWith(failDownloads)) throw new Error('Download canceled');
        files.set(filename, url.startsWith('data:') ? decode(url.split(',')[1]!) : url);
        return names.push(filename) - 1;
      },
      search: async ({ id }: { id: number }) => [{ state: 'complete', filename: names[id], exists: true }],
      onChanged: event(),
    },
  });
  Object.assign(browser.runtime, {
    getContexts: async () => [],
    getManifest: () => ({ version: '1.2.3' }),
    sendMessage: async ({ base64 }: { base64: string }) => `data:;base64,${base64}`,
    onMessage: { addListener: (l: typeof send) => (send = l), removeListener: () => {} },
  });
  Object.assign(browser.tabs, { get: async () => ({ url: 'https://e.com/next', status: 'loading', discarded: false, active: true }) });
  background.main();
});

/** Clicks the menu item, and waits for the editor. */
async function open(menuItemId: string) {
  const count = editors.length;
  click({ menuItemId }, tab);
  await vi.waitFor(() => expect(editors.length).toBe(count + 1), 3000);
  return editors.at(-1)!;
}
/** Clicks Save in the editor, and waits for the message. */
const saveEditor = ([, markdown, request]: (typeof editors)[number], includePage = false, saveImages = true) =>
  result(() => send({ ...request, target: 'background', markdown, includePage, saveImages }, { id: browser.runtime.id, tab }));
const clip = async (menuItemId: string, includePage = false) => saveEditor(await open(menuItemId), includePage);
const choose = (menuItemId: string) => result(() => click({ menuItemId }, tab));

async function result(action: () => void) {
  const count = toasts.length;
  action();
  await vi.waitFor(() => expect(toasts.length).toBe(count + 1), 3000);
  return toasts.at(-1)!;
}
const paths = () => [...files.keys()].map((path) => path.replace(/\d{4}(-\d\d){2}-(-\d\d){3}/g, 'STAMP')).sort();
const errorFile = () => [...files].find(([path]) => path.endsWith('-error.txt'))![1];

const markdownFile = () => [...files].find(([path]) => path.endsWith('.md'))![1];

describe('editor before saving', () => {
  it('shows a new clip with its header, and saves nothing until Save', async () => {
    const [file, markdown, request] = await open('clip-selection');
    expect(file).toMatch(/^[\d-]+\.md$/);
    expect(markdown).toMatch(/^https:\/\/e\.com\/page  \n.+\n\ntext\n$/);
    expect(paths()).toEqual([]);
    expect(toasts).toEqual([]);
    expect(await browser.storage.local.get()).toEqual({});

    const [kind, title] = await saveEditor([file, `${markdown}my note\n`, request]);
    expect(kind).toBe('success');
    expect(title).toContain(`/${file}`);
    expect(markdownFile()).toBe(`${markdown}my note\n`);
  });

  it('saves each new clip to a file of its own', async () => {
    await clip('clip-selection');
    const [first] = [...files];
    clipResult = { markdown: 'second\n', nonce: 'n', images: [] };
    expect((await clip('clip-selection'))[1]).toMatch(/^Saved to /);
    expect(paths()).toEqual(['web-clips/STAMP.md', 'web-clips/STAMP.md']);
    expect([...files][0]).toEqual(first);
    expect([...files][1]![1]).toContain('second');
  });

  it('shows the whole file for an append, and leaves it alone until Save', async () => {
    await clip('clip-selection');
    const before = markdownFile();
    clipResult = { markdown: 'more\n', nonce: 'n', images: [] };
    const [file, markdown, request] = await open('append-to-last-clip');
    expect(markdown).toBe(`${before.trimEnd()}\n\n---\nmore\n`);
    expect(markdownFile()).toBe(before);
    expect((await saveEditor([file, `${markdown}my note\n`, request]))[1]).toMatch(/^Appended to /);
    expect(markdownFile()).toBe(`${markdown}my note\n`);
  });

  it('does not open for an append without an earlier clip', async () => {
    expect((await choose('append-to-last-clip'))[2][0]).toBe('There is no clip to append to yet.');
    expect(editors).toEqual([]);
  });

  it('refuses the older of two open appends', async () => {
    await clip('clip-selection');
    const older = await open('append-to-last-clip');
    await clip('append-to-last-clip');
    const saved = markdownFile();
    const [kind, , details] = await saveEditor(older);
    expect(kind).toBe('error');
    expect(details[0]).toBe('The clip changed while the editor was open. Nothing was saved.');
    expect(markdownFile()).toBe(saved);
  });

  it('does not even capture the page when it is not included', async () => {
    capture = vi.fn(async () => new Blob(['page']));
    expect((await clip('clip-selection'))[0]).toBe('success');
    expect(paths()).toEqual(['web-clips/STAMP.md']);
    expect(capture).not.toHaveBeenCalled();
  });

  it('adds the page on an append that includes it, and keeps it on one that does not', async () => {
    await clip('clip-selection');
    await clip('append-to-last-clip', true);
    const copy = () => [...files].filter(([path]) => path.endsWith('.mhtml')).map(([, content]) => content);
    expect(copy()).toEqual(['page']);
    capture = async () => new Blob(['newer page']);
    await clip('append-to-last-clip');
    expect(copy()).toEqual(['page']);
  });

  it('uses the capture for images without saving it, and does not mind if that fails', async () => {
    capture = vi.fn(() => Promise.reject(new Error('Failed to generate MHTML')));
    const url = `data:image/png;base64,${btoa('a')}`;
    clipResult = { markdown: `![p](${imageToken('n', 0)})\n`, nonce: 'n', images: [{ memoryUrls: [], url }] };
    const [kind, , details] = await clip('clip-selection');
    expect(capture).toHaveBeenCalledOnce();
    expect([kind, details]).toEqual(['success', []]);
    expect(paths()).toEqual(['web-clips/STAMP/STAMP.md', 'web-clips/STAMP/img/image-01.png']);
  });

  it('does not save an image that was deleted in the editor', async () => {
    const image = (content: string) => ({ memoryUrls: [], url: `data:image/png;base64,${btoa(content)}` });
    const link = (i: number) => `![p](${imageToken('n', i)})`;
    clipResult = { markdown: `${link(0)} ${link(1)}\n`, nonce: 'n', images: [image('a'), image('b')] };
    const [file, markdown, request] = await open('clip-selection');
    expect((await saveEditor([file, markdown.replace(link(0), 'gone'), request]))[0]).toBe('success');
    expect(markdownFile()).toContain('gone ![p](img/image-01.png)\n');
    expect([...files].filter(([path]) => path.includes('/img/')).map(([, content]) => content)).toEqual(['b']);
  });
});

describe('Save Images unchecked', () => {
  const url = `data:image/png;base64,${btoa('a')}`;
  beforeEach(() => {
    clipResult = { markdown: `text\n\n![p](${imageToken('n', 0)})\n`, nonce: 'n', images: [{ memoryUrls: [], url }], textLinks: [] };
  });

  it('saves only the Markdown, without images, and captures nothing', async () => {
    capture = vi.fn(async () => new Blob(['page']));
    const [file, markdown, request] = await open('clip-selection');
    expect((await saveEditor([file, `${markdown}\nmy note\n`, request], false, false))[0]).toBe('success');
    expect(paths()).toEqual(['web-clips/STAMP.md']);
    expect(markdownFile()).toMatch(/\n\ntext\n\nmy note\n$/);
    expect(capture).not.toHaveBeenCalled();
  });

  it('can still include the page', async () => {
    expect((await saveEditor(await open('clip-selection'), true, false))[0]).toBe('success');
    expect(paths()).toEqual(['web-clips/STAMP/STAMP.md', 'web-clips/STAMP/STAMP.mhtml']);
  });

  it('leaves the images of earlier clips alone on an append', async () => {
    await clip('clip-selection');
    await saveEditor(await open('append-to-last-clip'), false, false);
    expect(markdownFile()).toMatch(/!\[p\]\(img\/image-01\.png\)\n\n---\ntext\n$/);
    expect(paths().filter((path) => path.includes('/img/'))).toHaveLength(1);
  });
});

describe('error reporting', () => {
  it('writes no error file when all goes well', async () => {
    expect((await clip('clip-selection', true))[0]).toBe('success');
    expect(paths()).toEqual(['web-clips/STAMP/STAMP.md', 'web-clips/STAMP/STAMP.mhtml']);
  });

  it('shows why Chrome could not capture a page, with the details in a file', async () => {
    capture = () => Promise.reject(new Error('Failed to generate MHTML'));
    const [kind, title, details] = await choose('save-entire-page');
    expect([kind, title]).toEqual(['error', 'Could not save the page']);
    expect(details[0]).toMatch(
      /^Could not write Downloads\/web-clips\/[\d-]+\.mhtml: Chrome could not capture this page: Failed to generate MHTML$/,
    );
    expect(details[1]).toMatch(/^Details: Downloads\/web-clips\/[\d-]+-error\.txt$/);
    expect(paths()).toEqual(['web-clips/STAMP-error.txt']);
    const text = errorFile();
    expect(text).toContain('Action: MHTML: Save Entire Page');
    expect(text).toContain('Page when clicked: https://e.com/page');
    expect(text).toContain('Page when reported: https://e.com/next (status: loading');
    expect(text).toContain('Extension: Web Clipper 1.2.3');
    expect(text).toMatch(/Caused by: Error: Failed to generate MHTML\n +at /);
  });

  it('says so when Chrome captures nothing', async () => {
    capture = async () => undefined;
    expect((await choose('save-entire-page'))[2][0]).toMatch(/: Chrome could not capture this page: it returned nothing\.$/);
  });

  /** A capture whose temporary file is gone by the time it is read. */
  const lost = () => {
    const blob = new Blob(['page']);
    blob.arrayBuffer = () => Promise.reject(new DOMException('A requested file could not be found', 'NotFoundError'));
    return blob;
  };

  it('captures the page again when Chrome lost the capture', async () => {
    let count = 0;
    capture = async () => (++count < 3 ? lost() : new Blob(['page']));
    expect((await clip('clip-selection', true)).slice(0, 1)).toEqual(['success']);
    expect(count).toBe(3);
    expect(paths()).toEqual(['web-clips/STAMP/STAMP.md', 'web-clips/STAMP/STAMP.mhtml']);
  });

  it('gives up when Chrome keeps losing it, and says whose file is missing', async () => {
    capture = vi.fn(async () => lost());
    const [kind, , details] = await clip('clip-selection', true);
    expect(kind).toBe('warning');
    expect(details[0]).toContain('.mhtml: Chrome captured this page 4 times, but its temporary file could not be read: ');
    expect(capture).toHaveBeenCalledTimes(4);
    expect(paths()).toEqual(['web-clips/STAMP-error.txt', 'web-clips/STAMP.md']);
  });

  it('names the Markdown file when that is what could not be written', async () => {
    failDownloads = '.md';
    const [kind, , details] = await clip('clip-selection');
    expect(kind).toBe('error');
    expect(details[0]).toMatch(/^Could not write Downloads\/web-clips\/[\d-]+\.md: Download canceled$/);
  });

  it('still saves the Markdown without the page copy, and the error file with the same name', async () => {
    capture = () => Promise.reject(new Error('Failed to generate MHTML'));
    const [kind, , details] = await clip('clip-selection', true);
    expect(kind).toBe('warning');
    expect(details[0]).toMatch(
      /^Page copy not saved: Could not write Downloads\/web-clips\/([\d-]+)\/\1\.mhtml: Chrome could not capture this page: Failed to generate MHTML$/,
    );
    expect(paths()).toEqual(['web-clips/STAMP-error.txt', 'web-clips/STAMP.md']);
    expect(new Set([...files.keys()].map((path) => path.replace(/(-error\.txt|\.md)$/, ''))).size).toBe(1);
  });

  it('puts the error file next to the last clip when appending fails', async () => {
    await clip('clip-selection');
    expect(paths()).toEqual(['web-clips/STAMP.md']);
    clipResult = { message: 'bad table', details: 'TypeError: bad table\n    at x' };
    const [kind, title, details] = await choose('append-to-last-clip');
    expect([kind, title]).toEqual(['error', 'Could not append']);
    expect(details[0]).toBe('The selection could not be converted: bad table');
    expect(paths()).toContain('web-clips/STAMP-error.txt');
    expect(errorFile()).toContain('Caused by: TypeError: bad table\n    at x');
  });

  it('says so when the page was reloaded before the selection could be read', async () => {
    readPage = async () => {
      pageId = 'second';
      throw new Error('Frame with ID 0 was removed.');
    };
    const [kind, title, details] = await choose('clip-selection');
    expect([kind, title]).toEqual(['error', 'Could not save the clip']);
    expect(details[0]).toBe('The page was reloaded or left before the selection could be read. Select it again.');
    expect(errorFile()).toContain('Caused by: Error: Frame with ID 0 was removed.');
  });

  it('says so for a clip that was still waiting for an earlier one when the page was reloaded', async () => {
    let reload = () => {};
    readPage = () => new Promise((_, reject) => (reload = () => reject(new Error('Frame with ID 0 was removed.'))));
    click({ menuItemId: 'clip-selection' }, tab);
    click({ menuItemId: 'clip-selection' }, tab);
    const waiting = reload;
    await vi.waitFor(() => expect(reload).not.toBe(waiting), 3000);
    readPage = async () => null;
    pageId = 'second';
    reload();
    await vi.waitFor(() => expect(toasts.length).toBe(2), 3000);
    for (const [, , details] of toasts) expect(details[0]).toMatch(/^The page was reloaded or left /);
  });

  it('does not blame a reload when nothing is selected', async () => {
    clipResult = null;
    expect((await choose('clip-selection'))[2][0]).toBe('Nothing is selected.');
  });

  it('still shows the error when the error file cannot be saved, and carries on', async () => {
    capture = () => Promise.reject(new Error('Failed to generate MHTML'));
    failDownloads = '.txt';
    const [, , details] = await choose('save-entire-page');
    expect(details[0]).toMatch(/Chrome could not capture this page: Failed to generate MHTML$/);
    expect(details[1]).toMatch(
      /^The error file could not be saved: Could not write Downloads\/web-clips\/[\d-]+-error\.txt: Download canceled$/,
    );
    capture = async () => new Blob(['page']);
    expect((await choose('save-entire-page'))[0]).toBe('success');
  });
});
