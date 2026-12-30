import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showEditor } from '@/utils/editor';

const host = () => document.querySelector<HTMLElement>('#web-clipper-editor');
const edit = (downloadId: number) => ({ type: 'save-last-clip', downloadId }) as const;
let root: ShadowRoot;
const sendMessage = vi.fn(async (_message: unknown) => undefined);

const textarea = () => root.querySelector('textarea')!;
const button = (label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!;
const key = (init: KeyboardEventInit) =>
  textarea().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, cancelable: true, ...init }));

beforeEach(() => {
  sendMessage.mockClear();
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
  const attach = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
    return (root = attach.call(this, init));
  });
});

afterEach(() => {
  host()?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('editor', () => {
  it('shows the file name and text as plain text, hidden from the page', () => {
    showEditor('stamp.md', '# <b>x</b>\n', edit(7), null);
    expect(root.textContent).toContain('stamp.md');
    expect(textarea().value).toBe('# <b>x</b>\n');
    expect(root.querySelector('b')).toBeNull();
    expect(host()!.shadowRoot).toBeNull();
    expect(host()!.textContent).toBe('');
  });

  it('shows the name of the extension', () => {
    showEditor('stamp.md', 'x', edit(7), { size: 1, pixels: [0, 0, 0, 255] });
    expect(root.textContent).toContain('Web Clipper');
  });

  it('uses a fixed-width font', () => {
    showEditor('stamp.md', 'x', edit(7), null);
    expect(textarea().style.fontFamily).toMatch(/monospace$/);
  });

  it('sends the edited text on Save, and closes', () => {
    showEditor('stamp.md', 'old', edit(7), null);
    textarea().value = 'new';
    button('Save').click();
    expect(sendMessage).toHaveBeenCalledWith({ target: 'background', type: 'save-last-clip', markdown: 'new', downloadId: 7 });
    expect(host()).toBeNull();
  });

  it('hands an unsaved clip back along with the edited text', () => {
    const draft = { mode: 'new', url: 'https://e.com/', name: 'stamp', nonce: 'n', images: [], downloadId: null } as const;
    showEditor('stamp.md', 'old', { type: 'save-draft', draft: { ...draft, images: [] } }, null);
    textarea().value = 'new';
    button('Save').click();
    expect(sendMessage).toHaveBeenCalledWith({ target: 'background', type: 'save-draft', markdown: 'new', draft });
  });

  it('saves with Ctrl+S', () => {
    showEditor('stamp.md', 'old', edit(7), null);
    key({ key: 's', ctrlKey: true });
    expect(sendMessage).toHaveBeenCalledOnce();
    expect(host()).toBeNull();
  });

  it('closes without saving on Cancel or Esc', () => {
    showEditor('stamp.md', 'old', edit(7), null);
    button('Cancel').click();
    expect(host()).toBeNull();
    showEditor('stamp.md', 'old', edit(7), null);
    key({ key: 'Escape' });
    expect(host()).toBeNull();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('inserts spaces for Tab, in place of the selection', () => {
    showEditor('stamp.md', 'abcd', edit(7), null);
    textarea().setSelectionRange(1, 3);
    key({ key: 'Tab' });
    expect(textarea().value).toBe('a    d');
    expect(textarea().selectionStart).toBe(5);
    expect(host()).not.toBeNull();
  });

  it('replaces an editor that is already open', () => {
    showEditor('a.md', 'a', edit(1), null);
    showEditor('b.md', 'b', edit(2), null);
    expect(document.querySelectorAll('#web-clipper-editor')).toHaveLength(1);
    expect(textarea().value).toBe('b');
  });

  it('keeps keys and clicks from the page', () => {
    const seen = vi.fn();
    for (const type of ['keydown', 'click']) document.addEventListener(type, seen);
    showEditor('stamp.md', 'x', edit(7), null);
    key({ key: 'k' });
    textarea().click();
    expect(seen).not.toHaveBeenCalled();
    expect(host()).not.toBeNull();
    for (const type of ['keydown', 'click']) document.removeEventListener(type, seen);
  });

  it('works when copied as text, as Chrome does', () => {
    new Function(`return (${showEditor.toString()})`)()('stamp.md', 'x', edit(7), null);
    expect(textarea().value).toBe('x');
  });
});
