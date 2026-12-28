import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showToast } from '@/utils/toast';

const host = () => document.querySelector<HTMLElement>('#web-clipper-toast');
let root: ShadowRoot;

beforeEach(() => {
  vi.useFakeTimers();
  const attach = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
    return (root = attach.call(this, init));
  });
});

afterEach(() => {
  host()?.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('toast', () => {
  it('shows the title and details as plain text, hidden from the page', () => {
    showToast('warning', 'Saved to <b>x</b>', ['one', 'two']);
    expect([...root.querySelectorAll('[role=status] > div')].map((e) => e.textContent)).toEqual(['Saved to <b>x</b>', 'one', 'two']);
    expect(root.querySelector('b')).toBeNull();
    expect(host()!.shadowRoot).toBeNull();
    expect(host()!.textContent).toBe('');
  });

  it('goes away by itself, later when there is a problem', () => {
    showToast('success', 'Saved', []);
    vi.advanceTimersByTime(9500);
    expect(host()).toBeNull();
    showToast('error', 'Could not save', ['why']);
    vi.advanceTimersByTime(23500);
    expect(host()).not.toBeNull();
    vi.advanceTimersByTime(1000);
    expect(host()).toBeNull();
  });

  it('replaces the previous toast, whose timer does not cut the new one short', () => {
    showToast('success', 'first', []);
    vi.advanceTimersByTime(6000);
    showToast('success', 'second', []);
    vi.advanceTimersByTime(6000);
    expect(document.querySelectorAll('#web-clipper-toast')).toHaveLength(1);
    expect(root.textContent).toBe('second');
  });

  it('is dismissed by a click the page does not see', () => {
    const seen = vi.fn();
    document.addEventListener('click', seen);
    showToast('success', 'Saved', []);
    root.querySelector<HTMLElement>('[role=status]')!.click();
    expect(host()).toBeNull();
    expect(seen).not.toHaveBeenCalled();
    document.removeEventListener('click', seen);
  });

  it('works when copied as text, as Chrome does', () => {
    new Function(`return (${showToast.toString()})`)()('success', 'Saved', []);
    expect(root.textContent).toBe('Saved');
  });
});
