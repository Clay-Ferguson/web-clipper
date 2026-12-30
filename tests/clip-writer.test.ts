import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appendedText, appendToLastClip as writeAppended, requireLastClip, rewriteLastClip, saveEntirePage, writeNewClip } from '@/utils/clip-writer';
import type { ResolvedImage } from '@/utils/images';
import { getLastClip, setLastClip } from '@/utils/last-clip';
import { imageToken, type ClipResult, type ImageData64 } from '@/utils/types';

/** A stand-in for Chrome's downloads: path -> base64. */
const disk = new Map<string, string>();
const ids: string[] = [];
let removable = true;
let failImages = false;
let failPages = false;

vi.mock('@/utils/save', () => ({
  saveFile: async (path: string, data: { base64: string }, conflict: string) => {
    if (failImages && path.includes('image-')) throw new Error('disk full');
    if (failPages && path.endsWith('.mhtml')) throw new Error('disk full');
    let used = path;
    for (let n = 1; conflict === 'uniquify' && disk.has(used); n++) used = path.replace(/(\.\w+)$/, ` (${n})$1`);
    disk.set(used, data.base64);
    return { id: ids.push(used) - 1, name: used.split('/').pop()! };
  },
  fileExists: async (id: number) => disk.has(ids[id]!),
  removeFile: async (id: number) => removable && disk.delete(ids[id]!),
}));

const read = (path: string) => new TextDecoder().decode(Uint8Array.from(atob(disk.get(path)!), (c) => c.charCodeAt(0)));
const files = () => [...disk.keys()].sort();

const text = (markdown: string): ClipResult => ({ markdown: `${markdown}\n`, nonce: 'n', images: [] });
function pictures(markdown: string, count: number): ClipResult {
  const links = Array.from({ length: count }, (_, i) => `![p](${imageToken('n', i)})`).join('');
  const images = Array.from({ length: count }, (_, i) => ({ memoryUrls: [], url: `https://e.com/${markdown}${i}.png` }));
  return { markdown: `${markdown} ${links}\n`, nonce: 'n', images };
}
/** Images with the given contents: equal contents are copies of the same image. */
const png = (...contents: string[]): ResolvedImage[] =>
  contents.map((content) => ({ source: 'memory', data: { mime: 'image/png', base64: btoa(content) } }));

const create = (clip = text('first'), images: ResolvedImage[] = []) =>
  writeNewClip({ ...clip, markdown: `https://e.com/  \nDATE\n\n${clip.markdown}` }, images, 'web-clips', 'stamp');

/** Both steps of an append, with nothing changed in the editor in between. */
async function appendToLastClip(clip: ClipResult, images: ResolvedImage[], url = '', page: ImageData64 | null = null) {
  const last = await requireLastClip('There is no clip to append to yet.');
  return writeAppended({ ...clip, markdown: appendedText(last, clip.markdown, url) }, images, last.downloadId, url, page);
}

beforeEach(async () => {
  disk.clear();
  ids.length = 0;
  removable = true;
  failImages = false;
  failPages = false;
  await browser.storage.local.clear();
});

describe('append', () => {
  it('needs an earlier clip', async () => {
    await expect(appendToLastClip(text('x'), [])).rejects.toThrow('no clip to append to');
  });

  it('adds text to the same file, again and again, with one header', async () => {
    await create();
    await appendToLastClip(text('second'), []);
    await appendToLastClip(text('third ünï'), []);
    expect(files()).toEqual(['web-clips/stamp.md']);
    expect(read('web-clips/stamp.md')).toBe('https://e.com/  \nDATE\n\nfirst\n\n---\nsecond\n\n---\nthird ünï\n');
  });

  it('puts the page address above an appended part only when the file does not have it yet', async () => {
    await create();
    await appendToLastClip(text('same page'), [], 'https://e.com/');
    await appendToLastClip(text('other page'), [], 'https://other.com/a');
    await appendToLastClip(text('other again'), [], 'https://other.com/a');
    expect(read('web-clips/stamp.md')).toBe(
      'https://e.com/  \nDATE\n\nfirst\n\n---\nsame page\n\n---\n' +
        'https://other.com/a\n\nother page\n\n---\nother again\n',
    );
  });

  it('moves a text-only clip into its own folder when images arrive', async () => {
    await create();
    await appendToLastClip(pictures('second', 1), png('a'));
    expect(files()).toEqual(['web-clips/stamp/img/image-01.png', 'web-clips/stamp/stamp.md']);
    expect(read('web-clips/stamp/stamp.md')).toContain('first\n\n---\nsecond ![p](img/image-01.png)\n');
  });

  it('keeps using that folder, and continues the image numbers', async () => {
    await create(pictures('first', 2), png('a', 'b'));
    await appendToLastClip(text('second'), []);
    await appendToLastClip(pictures('third', 2), png('c', 'd'));
    expect(files()).toEqual([
      ...[1, 2, 3, 4].map((n) => `web-clips/stamp/img/image-0${n}.png`),
      'web-clips/stamp/stamp.md',
    ]);
    expect(read('web-clips/stamp/stamp.md')).toContain('third ![p](img/image-03.png)![p](img/image-04.png)');
  });

  it('never overwrites an image, and links to the name actually used', async () => {
    await create(pictures('first', 1), png('a'));
    disk.set('web-clips/stamp/img/image-02.png', 'other');
    await appendToLastClip(pictures('second', 1), png('b'));
    expect(disk.get('web-clips/stamp/img/image-02.png')).toBe('other');
    expect(disk.has('web-clips/stamp/img/image-02 (1).png')).toBe(true);
    expect(read('web-clips/stamp/stamp.md')).toContain('![p](img/image-02%20%281%29.png)');
  });

  it('does not move the file when no image could be saved', async () => {
    await create();
    failImages = true;
    await appendToLastClip(pictures('second', 1), png('a'));
    expect(files()).toEqual(['web-clips/stamp.md']);
    expect(read('web-clips/stamp.md')).toContain('![p](https://e.com/second0.png)');
  });

  it('follows the newest clip', async () => {
    await create();
    await writeNewClip(text('newer'), [], 'web-clips', 'stamp2');
    await appendToLastClip(text('more'), []);
    expect(read('web-clips/stamp2.md')).toBe('newer\n\n---\nmore\n');
    expect(read('web-clips/stamp.md')).not.toContain('more');
  });

  it('refuses when the file is gone, and changes nothing', async () => {
    await create();
    disk.clear();
    await expect(appendToLastClip(text('x'), [])).rejects.toThrow('moved or deleted');
    expect(files()).toEqual([]);
  });

  it('saves the text as it was edited', async () => {
    await create();
    const { downloadId } = (await getLastClip())!;
    await writeAppended(text('all edited'), [], downloadId);
    expect(read('web-clips/stamp.md')).toBe('all edited\n');
  });

  it('refuses when the clip was written again while the editor was open', async () => {
    await create();
    const { downloadId } = (await getLastClip())!;
    await appendToLastClip(text('other'), []);
    await expect(writeAppended(text('late'), [], downloadId)).rejects.toThrow('changed while the editor was open');
    expect(read('web-clips/stamp.md')).toContain('other');
  });

  it('reports an old copy that could not be removed, but keeps appending to the new one', async () => {
    await create();
    removable = false;
    expect(await appendToLastClip(pictures('second', 1), png('a'))).toEqual({
      path: 'web-clips/stamp/stamp.md',
      warnings: ['The old copy could not be removed: web-clips/stamp.md'],
      errors: [],
    });
    expect((await getLastClip())!.dir).toBe('web-clips/stamp');
    await appendToLastClip(text('third'), []);
    expect(read('web-clips/stamp/stamp.md')).toContain('third');
  });
});

describe('duplicate images', () => {
  const folder = 'web-clips/stamp';
  const markdown = () => read(`${folder}/stamp.md`);
  const images = () => files().filter((path) => path.includes('/img/')).map((path) => path.split('/').pop());

  it('saves an image once when a selection has it under two addresses', async () => {
    await create(pictures('first', 3), png('a', 'a', 'b'));
    expect(images()).toEqual(['image-01.png', 'image-02.png']);
    expect(markdown()).toContain('first ![p](img/image-01.png)![p](img/image-01.png)![p](img/image-02.png)');
  });

  it('links an appended copy to the image already there', async () => {
    await create(pictures('first', 1), png('a'));
    const report = await appendToLastClip(pictures('second', 1), png('a'));
    expect(report).toEqual({ path: `${folder}/stamp.md`, warnings: [], errors: [] });
    expect(images()).toEqual(['image-01.png']);
    expect(markdown()).toContain('second ![p](img/image-01.png)');
  });

  it('gives new images the next number, without gaps for copies', async () => {
    await create(pictures('first', 2), png('a', 'b'));
    await appendToLastClip(pictures('second', 3), png('b', 'c', 'a'));
    await appendToLastClip(pictures('third', 2), png('c', 'd'));
    expect(images()).toEqual(['image-01.png', 'image-02.png', 'image-03.png', 'image-04.png']);
    expect(markdown()).toContain('second ![p](img/image-02.png)![p](img/image-03.png)![p](img/image-01.png)');
    expect(markdown()).toContain('third ![p](img/image-03.png)![p](img/image-04.png)');
  });

  it('saves an image again if its file was deleted, and links later copies to the new file', async () => {
    await create(pictures('first', 1), png('a'));
    disk.delete(`${folder}/img/image-01.png`);
    await appendToLastClip(pictures('second', 1), png('a'));
    await appendToLastClip(pictures('third', 1), png('a'));
    expect(images()).toEqual(['image-02.png']);
    expect(markdown()).toContain('second ![p](img/image-02.png)');
    expect(markdown()).toContain('third ![p](img/image-02.png)');
  });

  it('links copies to the name Chrome actually used', async () => {
    disk.set(`${folder}/img/image-01.png`, 'other');
    await create(pictures('first', 1), png('a'));
    await appendToLastClip(pictures('second', 1), png('a'));
    expect(images()).toEqual(['image-01 (1).png', 'image-01.png']);
    expect(markdown()).toContain('second ![p](img/image-01%20%281%29.png)');
  });

  it('links each copy to its own address when saving fails, and saves it next time', async () => {
    failImages = true;
    const report = await create(pictures('first', 2), png('a', 'a'));
    expect(report.warnings).toEqual(['Images not saved, linked to the web instead: 2 of 2']);
    expect(read('web-clips/stamp.md')).toContain('![p](https://e.com/first0.png)![p](https://e.com/first1.png)');
    expect((await getLastClip())!.images).toEqual({});
    failImages = false;
    await appendToLastClip(pictures('second', 1), png('a'));
    expect(images()).toHaveLength(1);
  });

  it('links only the damaged image to the web', async () => {
    const damaged: ResolvedImage = { source: 'memory', data: { mime: 'image/png', base64: '%' } };
    const report = await create(pictures('first', 2), [damaged, ...png('a')]);
    expect(report.warnings).toEqual(['Images not saved, linked to the web instead: 1 of 2']);
    expect(markdown()).toContain('first ![p](https://e.com/first0.png)![p](img/image-01.png)');
  });

  it('still knows the images after the text was edited', async () => {
    await create(pictures('first', 1), png('a'));
    await rewriteLastClip('edited\n', (await getLastClip())!.downloadId);
    await appendToLastClip(pictures('second', 1), png('a'));
    expect(images()).toEqual(['image-01.png']);
    expect(markdown()).toBe('edited\n\n---\nsecond ![p](img/image-01.png)\n');
  });

  it('appends to a clip saved before images were tracked', async () => {
    await create(pictures('first', 1), png('a'));
    const { images: _, ...old } = (await getLastClip())!;
    await setLastClip(old);
    await appendToLastClip(pictures('second', 1), png('a'));
    await appendToLastClip(pictures('third', 1), png('a'));
    expect(images()).toEqual(['image-01.png', 'image-02.png']);
    expect(markdown()).toContain('third ![p](img/image-02.png)');
  });

  it('does not look in other clips', async () => {
    await create(pictures('first', 1), png('a'));
    await writeNewClip(pictures('newer', 1), png('a'), 'web-clips', 'stamp2');
    expect(disk.has('web-clips/stamp2/img/image-01.png')).toBe(true);
  });
});

describe('page copy', () => {
  const A = 'https://a.com/';
  const B = 'https://b.com/';
  const page = (content: string) => ({ mime: 'multipart/related', base64: btoa(content) });
  const createWithPage = (content: string) =>
    writeNewClip(text('first'), [], 'web-clips', 'stamp', A, page(content));
  const append = (url: string, content: string) => appendToLastClip(text('more'), [], url, page(content));
  const copies = () =>
    Object.fromEntries(files().filter((f) => f.endsWith('.mhtml')).map((f) => [f.replace('web-clips/stamp/', ''), read(f)]));

  it('is saved unchanged beside the Markdown, in a folder of their own', async () => {
    expect(await createWithPage('whole page')).toEqual({ path: 'web-clips/stamp/stamp.md', warnings: [], errors: [] });
    expect(files()).toEqual(['web-clips/stamp/stamp.md', 'web-clips/stamp/stamp.mhtml']);
    expect(copies()).toEqual({ 'stamp.mhtml': 'whole page' });
    expect(read('web-clips/stamp/stamp.md')).toBe('first\n');
  });

  it('is overwritten as long as the address stays the same', async () => {
    await createWithPage('a1');
    await append(A, 'a2');
    await rewriteLastClip('edited\n', (await getLastClip())!.downloadId);
    await append(A, 'a3');
    expect(copies()).toEqual({ 'stamp.mhtml': 'a3' });
  });

  it('is a new file for another address, and each address keeps its own', async () => {
    await createWithPage('a1');
    await append(B, 'b1');
    await append(B, 'b2');
    expect(copies()).toEqual({ 'stamp.mhtml': 'a1', 'stamp-02.mhtml': 'b2' });
    await append(A, 'a2');
    await append(`${B}?page=2`, 'c1');
    expect(copies()).toEqual({ 'stamp.mhtml': 'a2', 'stamp-02.mhtml': 'b2', 'stamp-03.mhtml': 'c1' });
  });

  it('only gives a warning when it cannot be saved, and keeps the earlier copy', async () => {
    await createWithPage('a1');
    failPages = true;
    expect((await append(A, 'a2')).warnings).toEqual(['Page copy not saved: disk full']);
    expect((await append(B, 'b1')).warnings).toEqual(['Page copy not saved: disk full']);
    expect(copies()).toEqual({ 'stamp.mhtml': 'a1' });
    failPages = false;
    await append(B, 'b2');
    expect(copies()).toEqual({ 'stamp.mhtml': 'a1', 'stamp-02.mhtml': 'b2' });
  });

  it('does not need a folder when a new clip has none', async () => {
    failPages = true;
    expect(await createWithPage('a1')).toEqual({
      path: 'web-clips/stamp.md',
      warnings: ['Page copy not saved: disk full'],
      errors: [new Error('Page copy not saved: disk full', { cause: new Error('disk full') })],
    });
  });

  it('never overwrites a file it did not save itself', async () => {
    disk.set('web-clips/stamp/stamp.mhtml', btoa('other'));
    await createWithPage('a1');
    await append(A, 'a2');
    expect(copies()).toEqual({ 'stamp.mhtml': 'other', 'stamp (1).mhtml': 'a2' });
  });

  it('moves a clip from before page copies into its own folder', async () => {
    await create();
    const { pages: _, ...old } = (await getLastClip())!;
    await setLastClip(old);
    await append(A, 'a1');
    expect(files()).toEqual(['web-clips/stamp/stamp.md', 'web-clips/stamp/stamp.mhtml']);
  });
});

describe('entire page', () => {
  const page = { mime: 'multipart/related', base64: btoa('whole page') };

  it('is a single file, and leaves the last clip as it was', async () => {
    await create();
    const last = await getLastClip();
    expect(await saveEntirePage(page, 'web-clips', 'stamp2')).toEqual({ path: 'web-clips/stamp2.mhtml', warnings: [], errors: [] });
    expect(files()).toEqual(['web-clips/stamp.md', 'web-clips/stamp2.mhtml']);
    expect(read('web-clips/stamp2.mhtml')).toBe('whole page');
    expect(await getLastClip()).toEqual(last);
  });

  it('fails when the file cannot be saved, since there is nothing else', async () => {
    failPages = true;
    await expect(saveEntirePage(page, 'web-clips', 'stamp')).rejects.toThrow('disk full');
  });
});

describe('edit', () => {
  const openedWith = async () => (await getLastClip())!.downloadId;

  it('needs an earlier clip', async () => {
    await expect(rewriteLastClip('x', 0)).rejects.toThrow('no clip to save to');
  });

  it('replaces the text of the file, and later appends keep the edit', async () => {
    await create();
    expect(await rewriteLastClip('edited\n', await openedWith())).toEqual({ path: 'web-clips/stamp.md', warnings: [], errors: [] });
    expect(files()).toEqual(['web-clips/stamp.md']);
    expect(read('web-clips/stamp.md')).toBe('edited\n');
    await appendToLastClip(text('more'), []);
    expect(read('web-clips/stamp.md')).toBe('edited\n\n---\nmore\n');
  });

  it('saves inside the folder of a clip with images', async () => {
    await create(pictures('first', 1), png('a'));
    expect((await rewriteLastClip('edited\n', await openedWith())).path).toBe('web-clips/stamp/stamp.md');
    expect(read('web-clips/stamp/stamp.md')).toBe('edited\n');
  });

  it('refuses when the clip was appended to while the editor was open', async () => {
    await create();
    const opened = await openedWith();
    await appendToLastClip(text('more'), []);
    await expect(rewriteLastClip('edited\n', opened)).rejects.toThrow('changed while the editor was open');
    expect(read('web-clips/stamp.md')).toContain('more');
  });

  it('refuses when the file is gone, and changes nothing', async () => {
    await create();
    const opened = await openedWith();
    disk.clear();
    await expect(rewriteLastClip('edited\n', opened)).rejects.toThrow('moved or deleted');
    expect(files()).toEqual([]);
  });
});

describe('report', () => {
  it('gives the path of the file, with no warnings when all went well', async () => {
    expect(await create()).toEqual({ path: 'web-clips/stamp.md', warnings: [], errors: [] });
    expect(await appendToLastClip(text('x'), [])).toEqual({ path: 'web-clips/stamp.md', warnings: [], errors: [] });
    expect(await create(pictures('p', 1), png('a'))).toEqual({ path: 'web-clips/stamp/stamp.md', warnings: [], errors: [] });
  });

  it('gives the name Chrome actually used', async () => {
    await create();
    expect((await create()).path).toBe('web-clips/stamp (1).md');
  });

  it('counts the images that were linked or left out', async () => {
    const clip = pictures('p', 3);
    clip.images[2]!.url = 'blob:https://e.com/1';
    const none = { source: 'unavailable', data: null } as const;
    expect((await create(clip, [...png('a'), none, none])).warnings).toEqual([
      'Images not saved, linked to the web instead: 1 of 3',
      'Images not saved, left out: 1 of 3',
    ]);
  });

  it('warns, rather than fails, when the clip cannot be remembered', async () => {
    const set = vi.spyOn(browser.storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
    expect(await create()).toMatchObject({
      path: 'web-clips/stamp.md',
      warnings: ['This clip cannot be appended to: quota'],
      errors: [{ cause: new Error('quota') }],
    });
    set.mockRestore();
    await expect(appendToLastClip(text('x'), [])).rejects.toThrow('no clip to append to');
  });
});
