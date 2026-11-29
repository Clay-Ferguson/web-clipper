import { describe, expect, it } from 'vitest';
import { clipName, frontMatter, slug, timestamp } from '@/utils/naming';
import { folderError, getFolder, normalizeFolder, setFolder } from '@/utils/settings';

const date = new Date(2026, 10, 9, 5, 4, 3);

describe('naming', () => {
  it('formats timestamps', () => expect(timestamp(date)).toBe('2026-11-09--05-04-03'));
  it('builds slugs', () => {
    expect(slug("What's New: A/B <Testing> | Site.com")).toBe('whats-new-a-b-testing-site-com');
    expect(slug('日本語 タイトル')).toBe('日本語-タイトル');
    expect(slug('🎉 !!')).toBe('');
    expect(slug('word '.repeat(30)).length).toBeLessThanOrEqual(60);
    expect(slug('word '.repeat(30))).not.toMatch(/-$/);
  });
  it('falls back to the timestamp alone', () => {
    expect(clipName(date, 'Some Article')).toBe('2026-11-09--05-04-03--some-article');
    expect(clipName(date, '')).toBe('2026-11-09--05-04-03');
  });
  it('writes a safe YAML header', () => {
    const out = frontMatter('He said: "hi"', 'https://e.com/', date);
    expect(out).toContain('title: "He said: \\"hi\\""\nsource: "https://e.com/"\n');
    expect(out).toMatch(/clipped: 2026-11-09T05:04:03[+-]\d\d:\d\d\n---\n\n$/);
  });
});

describe('folder setting', () => {
  it('accepts relative folders', () => {
    expect(folderError('web-clips')).toBeNull();
    expect(folderError('notes/web clips/')).toBeNull();
    expect(normalizeFolder(' notes // web clips/ ')).toBe('notes/web clips');
  });
  it.each(['', '  ', '/home/me', '~/clips', 'C:\\clips', '../up', 'a/../b', 'a/.hidden', 'a:b', 'a\\b'])('rejects %j', (f) => {
    expect(folderError(f)).not.toBeNull();
  });
  it('stores the folder and defaults to web-clips', async () => {
    expect(await getFolder()).toBe('web-clips');
    await setFolder('notes/clips/');
    expect(await getFolder()).toBe('notes/clips');
  });
});
