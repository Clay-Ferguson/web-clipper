import type { ClipDraft } from './types';

/** What Save in the editor is for. */
export type EditorRequest =
  /** `downloadId` is the one the editor was opened with, to detect a change in the meantime. */
  | { type: 'save-last-clip'; downloadId: number }
  | { type: 'save-draft'; draft: ClipDraft };

/** What the editor sends to the background worker when Save is clicked. */
export type EditorMessage = EditorRequest & {
  target: 'background';
  markdown: string;
  /** Whether to save a copy of the page too. Always false for the last clip, which gets none when edited. */
  includePage: boolean;
};

/** What the editor sends to the background worker when "Include MHTML File" is checked or unchecked. */
export interface IncludePageMessage {
  target: 'background';
  type: 'set-include-page';
  includePage: boolean;
}

/**
 * The extension's icon as raw RGBA pixels. An <img> in the page could be
 * blocked by the page's Content Security Policy; a canvas cannot.
 */
export interface IconPixels {
  size: number;
  pixels: number[];
}

/**
 * Shows a dialog over the page for editing a clip's text before it is saved.
 * `request` goes back to the background worker with the text on Save, and nowhere on Cancel.
 * `includePageChecked` is how "Include MHTML File" starts out; the last clip does not have that checkbox.
 * Chrome copies this function into the page as text, so it must not use
 * anything defined outside it.
 */
export function showEditor(
  fileName: string,
  markdown: string,
  request: EditorRequest,
  icon: IconPixels | null,
  includePageChecked = false,
): void {
  const id = 'web-clipper-editor';
  document.getElementById(id)?.remove();

  const host = document.createElement('div');
  host.id = id;
  // Inline and !important, so that no style of the page can win.
  host.style.cssText = [
    'all: initial',
    'position: fixed',
    'inset: 0',
    // Not 100vw: that includes the page's scrollbar, which would push the dialog to the right.
    'width: 100%',
    'height: 100%',
    'margin: 0',
    'padding: 0',
    'border: none',
    'background: rgba(0, 0, 0, 0.45)',
    'z-index: 2147483647',
    'display: flex',
    'align-items: center',
    'justify-content: center',
  ]
    .map((rule) => `${rule} !important`)
    .join(';');

  // Closed, so that the page cannot read the clip.
  const root = host.attachShadow({ mode: 'closed' });
  const panel = document.createElement('div');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', `Edit ${fileName}`);
  panel.style.cssText = `
    box-sizing: border-box; display: flex; flex-direction: column; gap: 10px;
    width: min(1000px, calc(100% - 32px)); height: min(800px, calc(100% - 32px)); padding: 14px 16px;
    border: 1px solid #d0d0d0; border-radius: 8px; background: #333333; color: #fff;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5); font: 14px/1.4 system-ui, sans-serif;`;

  const header = document.createElement('div');
  header.style.cssText = 'display: flex; align-items: center; gap: 16px;';
  const name = document.createElement('div');
  name.textContent = fileName;
  name.style.cssText = 'flex: 1; min-width: 0; font-weight: 600; text-align: right; overflow-wrap: anywhere;';
  const brand = document.createElement('div');
  brand.style.cssText = `
    display: flex; align-items: center; gap: 8px; white-space: nowrap;
    color: #d0d0d0; font-size: 17px; font-weight: 600;`;
  const context = icon && document.createElement('canvas').getContext('2d');
  if (icon && context) {
    context.canvas.width = context.canvas.height = icon.size;
    context.putImageData(new ImageData(Uint8ClampedArray.from(icon.pixels), icon.size, icon.size), 0, 0);
    context.canvas.style.cssText = 'display: block; width: 26px; height: 26px;';
    brand.append(context.canvas);
  }
  brand.append('Web Clipper');
  header.append(brand, name);

  const text = document.createElement('textarea');
  text.value = markdown;
  text.spellcheck = false;
  text.setAttribute('aria-label', 'Clip text');
  text.style.cssText = `
    box-sizing: border-box; flex: 1; width: 100%; min-height: 0; margin: 0; padding: 10px;
    resize: none; border: 1px solid #4a4a4a; border-radius: 4px; outline: none;
    background: #1e1e1e; color: #e0e0e0; caret-color: #fff; color-scheme: dark; white-space: pre-wrap; overflow-wrap: anywhere; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; tab-size: 4;
    font: 16px/1.45 ui-monospace, "Cascadia Mono", Menlo, Consolas, "Courier New", monospace;`;

  const footer = document.createElement('div');
  footer.style.cssText = 'display: flex; align-items: center; justify-content: flex-end; gap: 8px;';
  const button = (label: string, background: string, border: string, color: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = `
      padding: 6px 16px; border-radius: 4px; cursor: pointer; font: 14px/1.4 system-ui, sans-serif;
      border: 1px solid ${border}; background: ${background}; color: ${color};`;
    return b;
  };
  // The dialog is dark gray: Cancel is darker still, Save a blue that stands out from it.
  const cancel = button('Cancel', '#242424', '#5a5a5a', '#fff');
  const save = button('Save', '#1e6fd9', '#3d8bf0', '#fff');
  const includePage = document.createElement('input');
  includePage.type = 'checkbox';
  includePage.checked = includePageChecked;
  includePage.style.cssText = 'width: 16px; height: 16px; margin: 0; cursor: pointer; accent-color: #1e6fd9; color-scheme: dark;';
  const includePageLabel = document.createElement('label');
  includePageLabel.style.cssText = 'display: flex; align-items: center; gap: 8px; margin-right: auto; cursor: pointer;';
  includePageLabel.append(includePage, 'Include MHTML File');
  // Editing the last clip only rewrites its text, so there is no page to save.
  if (request.type === 'save-draft') footer.append(includePageLabel);
  footer.append(cancel, save);
  panel.append(header, text, footer);
  root.append(panel);

  const send = (message: EditorMessage | IncludePageMessage) => {
    const runtime = (globalThis as unknown as { chrome: { runtime: { sendMessage(m: unknown): Promise<unknown> } } })
      .chrome.runtime;
    void runtime.sendMessage(message).catch(() => {});
  };
  const close = () => host.remove();
  const submit = () => {
    // The background worker reports the result with a toast.
    send({ ...request, target: 'background', markdown: text.value, includePage: includePage.checked });
    close();
  };
  cancel.addEventListener('click', close);
  save.addEventListener('click', submit);
  // Remembered right away, so that it stays as it is even after Cancel.
  includePage.addEventListener('change', () => {
    send({ target: 'background', type: 'set-include-page', includePage: includePage.checked });
  });

  // Tab indents instead of leaving the text box; Esc and Ctrl+S still close it.
  const indent = '    ';
  text.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    // execCommand keeps the change undoable with Ctrl+Z.
    if (!document.execCommand?.('insertText', false, indent)) {
      text.setRangeText(indent, text.selectionStart, text.selectionEnd, 'end');
    }
  });

  // Keys typed here must not trigger the page's own shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress']) {
    host.addEventListener(type, (event) => {
      event.stopPropagation();
      if (type !== 'keydown') return;
      const key = event as KeyboardEvent;
      if (key.key === 'Escape') {
        key.preventDefault();
        close();
      } else if ((key.ctrlKey || key.metaKey) && key.key.toLowerCase() === 's') {
        key.preventDefault();
        submit();
      }
    });
  }
  // The page must not see clicks either; a click on the backdrop does nothing.
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel']) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }

  document.documentElement.append(host);
  // A popover is drawn above the page's own dialogs and full-screen elements.
  host.popover = 'manual';
  host.showPopover?.();

  text.focus();
  text.setSelectionRange(text.value.length, text.value.length);
  text.scrollTop = text.scrollHeight;
}
