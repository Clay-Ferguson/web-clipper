import { beforeEach, describe, expect, it, vi } from 'vitest';
import html from '@/entrypoints/options/index.html?raw';
import { getFolder } from '@/utils/settings';

const folder = () => document.querySelector<HTMLInputElement>('#folder')!;

/** Opens the page anew, and waits until it shows the settings. */
async function open(): Promise<void> {
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  vi.resetModules();
  await import('@/entrypoints/options/main');
  await vi.waitFor(() => expect(folder().value).not.toBe(''));
}

async function save(): Promise<void> {
  document.querySelector('#form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(document.querySelector('#status')!.textContent).toBe('Saved.'));
}

beforeEach(() => browser.storage.sync.clear());

describe('options page', () => {
  it('shows the folder, and remembers a change once saved', async () => {
    await open();
    expect(folder().value).toBe('web-clips');
    folder().value = 'notes/clips/';
    expect(await getFolder()).toBe('web-clips');
    await save();
    expect(await getFolder()).toBe('notes/clips');

    await open();
    expect(folder().value).toBe('notes/clips');
  });
});
