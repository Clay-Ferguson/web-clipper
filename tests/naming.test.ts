import { describe, expect, it } from 'vitest';
import { clipHeader, displayDate, timestamp } from '@/utils/naming';
import { folderError, getFolder, getSeparateImages, normalizeFolder, setFolder, setSeparateImages } from '@/utils/settings';

const date = new Date(2026, 10, 9, 5, 4, 3);

describe('naming', () => {
  it('formats timestamps', () => expect(timestamp(date)).toBe('2026-11-09--05-04-03'));
  it('formats the date for reading', () => {
    expect(displayDate(date)).toBe('2026-11-09 05:04:03 AM');
    expect(displayDate(new Date(2026, 10, 9, 0, 0, 5))).toBe('2026-11-09 12:00:05 AM');
    expect(displayDate(new Date(2026, 10, 9, 12, 0, 0))).toBe('2026-11-09 12:00:00 PM');
    expect(displayDate(new Date(2026, 10, 9, 23, 59, 59))).toBe('2026-11-09 11:59:59 PM');
  });
  it('writes the source and date as plain lines', () => {
    expect(clipHeader('https://e.com/a', date)).toBe('https://e.com/a  \n2026-11-09 05:04:03 AM\n\n');
    expect(clipHeader('', date)).toBe('2026-11-09 05:04:03 AM\n\n');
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

describe('separate images', () => {
  it('are off until turned on', async () => {
    expect(await getSeparateImages()).toBe(false);
    await setSeparateImages(true);
    expect(await getSeparateImages()).toBe(true);
    await setSeparateImages(false);
    expect(await getSeparateImages()).toBe(false);
  });
});
