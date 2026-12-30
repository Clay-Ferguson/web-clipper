import { linkImages } from './assemble';
import { textToBase64 } from './base64';
import { errorMessage, notWritten, wrapError } from './errors';
import { extensionFor, hashImage, type ResolvedImage } from './images';
import { getLastClip, setLastClip, type LastClip } from './last-clip';
import { fileExists, removeFile, saveFile, type SavedFile } from './save';
import type { ClipResult, ImageData64, SaveReport } from './types';

/** Images go in this folder, next to the Markdown file. */
const IMAGE_DIR = 'img';

/**
 * The last clip, if its file is still there. `missing` is the error if there is none.
 * `openedWith` is the download id the editor was opened with: if the file was
 * written since (by an append), saving would lose that, so it is refused.
 */
export async function requireLastClip(missing: string, openedWith?: number): Promise<LastClip> {
  const last = await getLastClip();
  if (!last) throw new Error(missing);
  if (openedWith !== undefined && last.downloadId !== openedWith) {
    throw new Error('The clip changed while the editor was open. Nothing was saved.');
  }
  if (!(await fileExists(last.downloadId))) {
    throw new Error('The last clip was moved or deleted. Save a new clip first.');
  }
  return last;
}

/**
 * The text of the last file with a clip added to the end.
 * `url` is the page the clip came from: if the file does not mention it yet, it goes on a
 * line of its own at the top of the appended part, so clips from other pages show their source.
 */
export function appendedText(last: LastClip, markdown: string, url: string): string {
  // The address and the clip go right under the divider, with a blank line between them.
  const source = url && !last.markdown.includes(url) ? `${url}\n\n` : '';
  // Without the blank line above it, "---" would turn the previous line into a heading.
  return `${last.markdown.trimEnd()}\n\n---\n${source}${markdown}`;
}

/**
 * Saves a clip as a new file, in its own folder if it has images or a page copy.
 * The clip's Markdown is the whole text of the file, with its header.
 * `page` is the whole page at `url` as MHTML, saved unchanged next to the Markdown file,
 * or the reason why there is none although there should be.
 */
export async function writeNewClip(
  clip: ClipResult,
  resolved: ResolvedImage[],
  folder: string,
  name: string,
  url = '',
  page: ImageData64 | Error | null = null,
): Promise<SaveReport> {
  const ownDir = `${folder}/${name}`;
  const images = await saveImages(clip, resolved, ownDir, 1, {});
  const copy = await savePage(page, url, ownDir, name, {});
  const ownFolder = images.anySaved || copy.saved;
  const dir = ownFolder ? ownDir : folder;
  const markdown = images.body;

  const saved = await saveMarkdown(`${dir}/${name}.md`, markdown, 'uniquify');
  const warnings = [...images.warnings, ...copy.warnings];
  const errors = [...images.errors, ...copy.errors];
  await remember(
    {
      dir,
      file: saved.name,
      ownFolder,
      markdown,
      nextImage: images.nextNumber,
      images: images.known,
      pages: copy.known,
      downloadId: saved.id,
    },
    warnings,
    errors,
  );
  return { path: `${dir}/${saved.name}`, warnings, errors };
}

/**
 * Writes the last file again with a clip added, moving it to its own folder if images or a page copy require one.
 * The clip's Markdown is the whole new text of the file (see `appendedText`), and
 * `openedWith` the download id of the file that text was made from.
 * `page` replaces the copy from the same address, if there is one, so the newest is kept.
 */
export async function appendToLastClip(
  clip: ClipResult,
  resolved: ResolvedImage[],
  openedWith: number,
  url = '',
  page: ImageData64 | Error | null = null,
): Promise<SaveReport> {
  const last = await requireLastClip('There is no clip to append to yet.', openedWith);

  const name = last.file.replace(/\.md$/, '');
  const ownDir = last.ownFolder ? last.dir : `${last.dir}/${name}`;
  const images = await saveImages(clip, resolved, ownDir, last.nextImage, last.images ?? {});
  const copy = await savePage(page, url, ownDir, name, last.pages ?? {});
  const move = (images.anySaved || copy.saved) && !last.ownFolder;
  const dir = move ? ownDir : last.dir;
  const markdown = images.body;

  const saved = await saveMarkdown(`${dir}/${last.file}`, markdown, move ? 'uniquify' : 'overwrite');
  const warnings = [...images.warnings, ...copy.warnings];
  const errors = [...images.errors, ...copy.errors];
  await remember(
    {
      dir,
      file: saved.name,
      ownFolder: last.ownFolder || move,
      markdown,
      nextImage: images.nextNumber,
      images: images.known,
      pages: copy.known,
      downloadId: saved.id,
    },
    warnings,
    errors,
  );
  // Only once the new copy is safely on disk.
  if (move && !(await removeFile(last.downloadId))) {
    warnings.push(`The old copy could not be removed: ${last.dir}/${last.file}`);
  }
  return { path: `${dir}/${saved.name}`, warnings, errors };
}

/**
 * Replaces the text of the last file with what was typed in the editor.
 * `openedWith` is the download id the editor was opened with (see `requireLastClip`).
 */
export async function rewriteLastClip(markdown: string, openedWith: number): Promise<SaveReport> {
  const last = await requireLastClip('There is no clip to save to.', openedWith);

  const saved = await saveMarkdown(`${last.dir}/${last.file}`, markdown, 'overwrite');
  const warnings: string[] = [];
  const errors: unknown[] = [];
  await remember({ ...last, file: saved.name, markdown, downloadId: saved.id }, warnings, errors);
  return { path: `${last.dir}/${saved.name}`, warnings, errors };
}

/** Saves a page on its own, without a Markdown file. */
export async function saveEntirePage(page: ImageData64, folder: string, name: string): Promise<SaveReport> {
  const saved = await saveFile(`${folder}/${name}.mhtml`, page, 'uniquify');
  return { path: `${folder}/${saved.name}`, warnings: [], errors: [] };
}

/** The file is already on disk by now, so a failure here is only a warning. */
async function remember(clip: LastClip, warnings: string[], errors: unknown[]): Promise<void> {
  try {
    await setLastClip(clip);
  } catch (error) {
    console.warn('[Web Clipper] clip not remembered', error);
    warnings.push(errorMessage(error));
    errors.push(error);
  }
}

interface SavedPage {
  saved: boolean;
  /** `known`, plus the copy that was saved now. */
  known: Record<string, string>;
  warnings: string[];
  errors: unknown[];
}

/**
 * Saves the page over the copy `known` lists for its address, or else as a new file.
 * The Markdown matters most, so a page copy that cannot be saved is only a warning.
 */
async function savePage(
  page: ImageData64 | Error | null,
  url: string,
  dir: string,
  name: string,
  known: Record<string, string>,
): Promise<SavedPage> {
  if (!page) return { saved: false, known, warnings: [], errors: [] };
  const existing = known[url];
  const number = Object.keys(known).length + 1;
  const file = existing ?? `${name}${number > 1 ? `-${String(number).padStart(2, '0')}` : ''}.mhtml`;
  try {
    if (page instanceof Error) throw notWritten(`${dir}/${file}`, page);
    const saved = await saveFile(`${dir}/${file}`, page, existing ? 'overwrite' : 'uniquify');
    return { saved: true, known: { ...known, [url]: saved.name }, warnings: [], errors: [] };
  } catch (error) {
    console.warn('[Web Clipper] page copy not saved', error);
    const problem = wrapError('Page copy not saved', error);
    return { saved: false, known, warnings: [problem.message], errors: [problem] };
  }
}

interface SavedImages {
  body: string;
  anySaved: boolean;
  /** `known`, plus the images that were saved now. */
  known: Record<string, SavedFile>;
  nextNumber: number;
  warnings: string[];
  errors: unknown[];
}

/** Saves the images that are not in the folder yet; `known` lists by hash those that are. */
async function saveImages(
  clip: ClipResult,
  resolved: ResolvedImage[],
  dir: string,
  firstNumber: number,
  known: Record<string, SavedFile>,
): Promise<SavedImages> {
  const hashes = await Promise.all(clip.images.map((image, i) => hashIfSavable(image.url, resolved[i]?.data)));

  // Saves run in parallel, so copies within this clip have to be found before any starts.
  const unique = new Map<string, number>();
  hashes.forEach((hash, i) => {
    if (hash && !unique.has(hash)) unique.set(hash, i);
  });

  const files = new Map<string, SavedFile>();
  await Promise.all(
    [...unique.keys()].map(async (hash) => {
      const file = known[hash];
      // It may have been deleted since, and then has to be saved again.
      if (file && (await fileExists(file.id))) files.set(hash, file);
    }),
  );

  const missing = [...unique].filter(([hash]) => !files.has(hash));
  const added: Record<string, SavedFile> = {};
  const errors: unknown[] = [];
  await Promise.all(
    missing.map(async ([hash, i], n) => {
      const data = resolved[i]!.data!;
      const number = String(firstNumber + n).padStart(2, '0');
      try {
        // Chrome changes the name rather than overwrite, so link to what it used.
        const path = `${dir}/${IMAGE_DIR}/image-${number}.${extensionFor(data)}`;
        const file = await saveFile(path, data, 'uniquify');
        files.set(hash, file);
        added[hash] = file;
      } catch (error) {
        console.warn('[Web Clipper] image not saved', clip.images[i]!.url, error);
        errors.push(wrapError(`Image not saved (${clip.images[i]!.url.slice(0, 200)})`, error));
      }
    }),
  );

  let linked = 0;
  let dropped = 0;
  const targets = clip.images.map((image, i) => {
    const file = files.get(hashes[i] ?? '');
    if (file) return `${IMAGE_DIR}/${file.name}`;
    if (/^https?:/.test(image.url)) {
      linked++;
      return image.url;
    }
    dropped++;
    return null;
  });
  const total = clip.images.length;
  const warnings: string[] = [];
  if (linked) warnings.push(`Images not saved, linked to the web instead: ${linked} of ${total}`);
  if (dropped) warnings.push(`Images not saved, left out: ${dropped} of ${total}`);
  return {
    body: linkImages(clip.markdown, clip.nonce, targets),
    anySaved: Object.keys(added).length > 0,
    known: { ...known, ...added },
    nextNumber: firstNumber + missing.length,
    warnings,
    errors,
  };
}

/** Null if there is nothing to save, or the data is damaged. */
async function hashIfSavable(url: string, data: ImageData64 | null | undefined): Promise<string | null> {
  if (!data || !extensionFor(data)) return null;
  try {
    return await hashImage(data);
  } catch (error) {
    console.warn('[Web Clipper] image not readable', url, error);
    return null;
  }
}

function saveMarkdown(path: string, markdown: string, conflict: 'uniquify' | 'overwrite'): Promise<SavedFile> {
  return saveFile(path, { mime: 'text/markdown', base64: textToBase64(markdown) }, conflict);
}
