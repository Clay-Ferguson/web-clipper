import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from '@/utils/save';

type Item = { state: string; danger: string; error?: string; filename: string };
type Listener = (delta: object) => void;

let item: Item;
let listeners: Set<Listener>;
const cancel = vi.fn(async (_id: number) => {});
const sendMessage = vi.fn(async (_message: unknown) => 'blob:x');
const page = { mime: 'multipart/related', base64: btoa('page') };

beforeEach(() => {
  item = { state: 'in_progress', danger: 'safe', filename: '/home/me/Downloads/a/stamp.mhtml' };
  listeners = new Set();
  cancel.mockClear();
  sendMessage.mockClear();
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(sendMessage);
  Object.assign(browser.downloads, {
    download: async () => 1,
    search: async () => [item],
    cancel,
    onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
  });
});
afterEach(() => vi.restoreAllMocks());

/** Lets saveFile get to where it waits for the download, then reports a change. */
async function change(delta: object): Promise<void> {
  await vi.waitFor(() => expect(listeners.size).toBe(1));
  listeners.forEach((listener) => listener({ id: 1, ...delta }));
}

describe('saveFile', () => {
  it('waits until the file is written', async () => {
    const saved = saveFile('a/stamp.mhtml', page, 'uniquify');
    await change({ danger: { current: 'safe' } });
    await change({ state: { current: 'complete' } });
    expect(await saved).toEqual({ id: 1, name: 'stamp.mhtml' });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('gives up on a file Chrome holds back, rather than wait for an approval nobody can give', async () => {
    const saved = expect(saveFile('a/stamp.mhtml', page, 'uniquify')).rejects.toThrow('held the file back');
    await change({ danger: { current: 'file' } });
    await saved;
    expect(cancel).toHaveBeenCalledWith(1);
    expect(listeners.size).toBe(0);
  });

  it('also does so when Chrome had already decided', async () => {
    item.danger = 'file';
    await expect(saveFile('a/stamp.mhtml', page, 'uniquify')).rejects.toThrow('held the file back');
  });

  it('refuses a file that is too large to hand over, before starting', async () => {
    const large = { mime: page.mime, base64: 'A'.repeat(64 * 1024 * 1024) };
    await expect(saveFile('a/stamp.mhtml', large, 'uniquify')).rejects.toThrow(
      'Could not write Downloads/a/stamp.mhtml: The file is too large (48 MB)',
    );
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
