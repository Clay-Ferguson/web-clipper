import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showEditor } from '@/utils/editor';
import type { ClipDraft } from '@/utils/types';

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
    expect(sendMessage).toHaveBeenCalledWith({ target: 'background', type: 'save-last-clip', markdown: 'new', downloadId: 7, includePage: false, saveImages: true });
    expect(host()).toBeNull();
  });

  const draft: ClipDraft = { mode: 'new', url: 'https://e.com/', name: 'stamp', nonce: 'n', images: [] };
  const checkbox = () => root.querySelector<HTMLInputElement>('input[type=checkbox]');

  it('offers to include the page for an unsaved clip, unchecked every time', () => {
    for (let i = 0; i < 2; i++) {
      showEditor('stamp.md', 'x', { type: 'save-draft', draft }, null);
      expect(checkbox()!.checked).toBe(false);
      expect(checkbox()!.closest('label')!.textContent).toBe('Include MHTML File');
      checkbox()!.closest('label')!.click();
      expect(checkbox()!.checked).toBe(true);
      button('Save').click();
      expect(sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ includePage: true }));
    }
  });

  it('offers to save the images next to that, checked every time', () => {
    for (let i = 0; i < 2; i++) {
      showEditor('stamp.md', 'x', { type: 'save-draft', draft }, null);
      const labels = [...root.querySelectorAll('label')];
      expect(labels.map((label) => label.textContent)).toEqual(['Include MHTML File', 'Save Images']);
      expect(labels[1]!.querySelector('input')!.checked).toBe(true);
      labels[1]!.click();
      button('Save').click();
      expect(sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ includePage: false, saveImages: false }));
    }
  });

  it('does not offer either when editing the last clip', () => {
    showEditor('stamp.md', 'x', edit(7), null);
    expect(checkbox()).toBeNull();
  });

  it('hands an unsaved clip back along with the edited text', () => {
    showEditor('stamp.md', 'old', { type: 'save-draft', draft }, null);
    textarea().value = 'new';
    button('Save').click();
    expect(sendMessage).toHaveBeenCalledWith({ target: 'background', type: 'save-draft', markdown: 'new', draft, includePage: false, saveImages: true });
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
