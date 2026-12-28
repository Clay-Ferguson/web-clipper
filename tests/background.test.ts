import { beforeEach, describe, expect, it, vi } from 'vitest';
import background from '@/entrypoints/background';

/** Runs the real background worker against a stand-in for Chrome. */
type Call = { func?: { name: string }; files?: string[]; args?: unknown[] };
let click: (info: object, tab: object) => void;
let files: Map<string, string>;
let toasts: [kind: string, title: string, details: string[]][];
let capture: () => Promise<Blob | undefined>;
let clipResult: unknown;
let failDownloads: string | undefined;

const tab = { id: 7, url: 'https://e.com/page' };
const event = () => ({ addListener: () => {}, removeListener: () => {} });
const decode = (base64: string) => new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));

beforeEach(async () => {
  files = new Map();
  toasts = [];
  capture = async () => new Blob(['page']);
  clipResult = { markdown: 'text\n', nonce: 'n', images: [] };
  failDownloads = undefined;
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
      executeScript: async ({ func, files: scripts, args }: Call) => {
        if (func?.name === 'showToast') toasts.push(args as (typeof toasts)[number]);
        if (scripts) return [{ result: clipResult }];
        return [{ frameId: 0, result: { focused: true } }];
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
    sendMessage: async () => 'blob:x',
  });
  Object.assign(browser.tabs, { get: async () => ({ url: 'https://e.com/next', status: 'loading', discarded: false, active: true }) });
  background.main();
});

async function choose(menuItemId: string) {
  const count = toasts.length;
  click({ menuItemId }, tab);
  await vi.waitFor(() => expect(toasts.length).toBe(count + 1), 3000);
  return toasts.at(-1)!;
}
const paths = () => [...files.keys()].map((path) => path.replace(/\d{4}(-\d\d){2}-(-\d\d){3}/g, 'STAMP')).sort();
const errorFile = () => [...files].find(([path]) => path.endsWith('-error.txt'))![1];

describe('error reporting', () => {
  it('writes no error file when all goes well', async () => {
    expect((await choose('clip-selection'))[0]).toBe('success');
    expect(paths()).toEqual(['web-clips/STAMP/STAMP.md', 'web-clips/STAMP/STAMP.mhtml']);
  });

  it('shows why Chrome could not capture a page, with the details in a file', async () => {
    capture = () => Promise.reject(new Error('Failed to generate MHTML'));
    const [kind, title, details] = await choose('save-entire-page');
    expect([kind, title]).toEqual(['error', 'Could not save the page']);
    expect(details[0]).toBe('Chrome could not capture this page: Failed to generate MHTML');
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
    expect((await choose('save-entire-page'))[2][0]).toBe('Chrome could not capture this page: it returned nothing.');
  });

  it('still saves the Markdown without the page copy, and the error file with the same name', async () => {
    capture = () => Promise.reject(new Error('Failed to generate MHTML'));
    const [kind, , details] = await choose('clip-selection');
    expect(kind).toBe('warning');
    expect(details[0]).toBe('Page copy not saved: Chrome could not capture this page: Failed to generate MHTML');
    expect(paths()).toEqual(['web-clips/STAMP-error.txt', 'web-clips/STAMP.md']);
    expect(new Set([...files.keys()].map((path) => path.replace(/(-error\.txt|\.md)$/, ''))).size).toBe(1);
  });

  it('puts the error file next to the last clip when appending fails', async () => {
    await choose('clip-selection');
    clipResult = { message: 'bad table', details: 'TypeError: bad table\n    at x' };
    const [kind, title, details] = await choose('append-to-last-clip');
    expect([kind, title]).toEqual(['error', 'Could not append']);
    expect(details[0]).toBe('The selection could not be converted: bad table');
    expect(paths()).toContain('web-clips/STAMP/STAMP-error.txt');
    expect(errorFile()).toContain('Caused by: TypeError: bad table\n    at x');
  });

  it('still shows the error when the error file cannot be saved, and carries on', async () => {
    capture = () => Promise.reject(new Error('Failed to generate MHTML'));
    failDownloads = '.txt';
    expect((await choose('save-entire-page'))[2]).toEqual([
      'Chrome could not capture this page: Failed to generate MHTML',
      'The error file could not be saved: Download canceled',
    ]);
    capture = async () => new Blob(['page']);
    expect((await choose('save-entire-page'))[0]).toBe('success');
  });
});
