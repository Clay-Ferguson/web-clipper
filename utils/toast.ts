export type ToastKind = 'success' | 'warning' | 'error';

/**
 * Shows a message in the corner of the page, replacing the previous one.
 * Chrome copies this function into the page as text, so it must not use
 * anything defined outside it.
 */
export function showToast(kind: ToastKind, title: string, details: string[]): void {
  const id = 'web-clipper-toast';
  document.getElementById(id)?.remove();

  const host = document.createElement('div');
  host.id = id;
  // Inline and !important, so that no style of the page can win.
  host.style.cssText = [
    'all: initial',
    'position: fixed',
    'inset: 16px 16px auto auto',
    'z-index: 2147483647',
    'display: block',
  ]
    .map((rule) => `${rule} !important`)
    .join(';');

  // Closed, so that the page cannot read where files are saved.
  const root = host.attachShadow({ mode: 'closed' });
  const box = document.createElement('div');
  const accent = { success: '#43a047', warning: '#ffa000', error: '#e53935' }[kind];
  box.style.cssText = `
    box-sizing: border-box; max-width: min(500px, calc(100vw - 32px)); padding: 12px 16px;
    border-left: 5px solid ${accent}; border-radius: 6px; background: #263238; color: #fff;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4); font: 14px/1.4 system-ui, sans-serif;
    overflow-wrap: anywhere; cursor: pointer; user-select: none;`;
  box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  box.title = 'Click to dismiss';
  for (const [i, text] of [title, ...details].entries()) {
    const line = document.createElement('div');
    line.textContent = text;
    line.style.cssText = i === 0 ? 'font-weight: 600' : 'margin-top: 4px';
    box.append(line);
  }
  root.append(box);

  // Dismissing must not clear the selection, and the page must not see the click.
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
    host.addEventListener(type, (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (type === 'click') host.remove();
    });
  }

  document.documentElement.append(host);
  // A popover is drawn above the page's own dialogs and full-screen elements.
  host.popover = 'manual';
  host.showPopover?.();

  const visibleFor = kind === 'success' ? 9000 : 24000;
  setTimeout(() => {
    const fade = host.animate?.({ opacity: [1, 0] }, { duration: 300, fill: 'forwards' });
    if (fade) fade.onfinish = () => host.remove();
    else host.remove();
  }, visibleFor);
}
