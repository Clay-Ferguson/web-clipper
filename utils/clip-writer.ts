import { linkImages } from './assemble';
import { textToBase64 } from './base64';
import { extensionFor, hashImage, type ResolvedImage } from './images';
import { getLastClip, setLastClip, type LastClip } from './last-clip';
import { fileExists, removeFile, saveFile, type SavedFile } from './save';
import type { ClipResult, ImageData64, SaveReport } from './types';

/** Images go in this folder, next to the Markdown file. */
const IMAGE_DIR = 'img';

/** Saves a clip as a new file, in its own folder if it has images. */
export async function writeNewClip(
  clip: ClipResult,
  resolved: ResolvedImage[],
  folder: string,
  name: string,
  header: string,
): Promise<SaveReport> {
  const ownDir = `${folder}/${name}`;
  const images = await saveImages(clip, resolved, ownDir, 1, {});
  const dir = images.anySaved ? ownDir : folder;
  const markdown = header + images.body;

  const saved = await saveMarkdown(`${dir}/${name}.md`, markdown, 'uniquify');
  const warnings = [...images.warnings];
  await remember(
    {
      dir,
      file: saved.name,
      ownFolder: images.anySaved,
      markdown,
      nextImage: images.nextNumber,
      images: images.known,
      downloadId: saved.id,
    },
    warnings,
  );
  return { path: `${dir}/${saved.name}`, warnings };
}

/**
 * Adds a clip to the end of the last file, moving it to its own folder if images require one.
 * `url` is the page the clip came from: if the file does not mention it yet, it goes on a
 * line of its own at the top of the appended part, so clips from other pages show their source.
 */
export async function appendToLastClip(clip: ClipResult, resolved: ResolvedImage[], url = ''): Promise<SaveReport> {
  const last = await getLastClip();
  if (!last) throw new Error('There is no clip to append to yet.');
  if (!(await fileExists(last.downloadId))) {
    throw new Error('The last clip was moved or deleted. Save a new clip first.');
  }

  const ownDir = last.ownFolder ? last.dir : `${last.dir}/${last.file.replace(/\.md$/, '')}`;
  const images = await saveImages(clip, resolved, ownDir, last.nextImage, last.images ?? {});
  const move = images.anySaved && !last.ownFolder;
  const dir = move ? ownDir : last.dir;
  // The address and the clip go right under the divider, with a blank line between them.
  const source = url && !last.markdown.includes(url) ? `${url}\n\n` : '';
  // Without the blank line above it, "---" would turn the previous line into a heading.
  const markdown = `${last.markdown.trimEnd()}\n\n---\n${source}${images.body}`;

  const saved = await saveMarkdown(`${dir}/${last.file}`, markdown, move ? 'uniquify' : 'overwrite');
  const warnings = [...images.warnings];
  await remember(
    {
      dir,
      file: saved.name,
      ownFolder: last.ownFolder || move,
      markdown,
      nextImage: images.nextNumber,
      images: images.known,
      downloadId: saved.id,
    },
    warnings,
  );
  // Only once the new copy is safely on disk.
  if (move && !(await removeFile(last.downloadId))) {
    warnings.push(`The old copy could not be removed: ${last.dir}/${last.file}`);
  }
  return { path: `${dir}/${saved.name}`, warnings };
}

/**
 * Replaces the text of the last file with what was typed in the editor.
 * `openedWith` is the download id the editor was opened with: if the file was
 * written since (by an append), saving would lose that, so nothing is saved.
 */
export async function rewriteLastClip(markdown: string, openedWith: number): Promise<SaveReport> {
  const last = await getLastClip();
  if (!last) throw new Error('There is no clip to save to.');
  if (last.downloadId !== openedWith) {
    throw new Error('The clip changed while the editor was open. Nothing was saved.');
  }
  if (!(await fileExists(last.downloadId))) {
    throw new Error('The last clip was moved or deleted. Save a new clip first.');
  }

  const saved = await saveMarkdown(`${last.dir}/${last.file}`, markdown, 'overwrite');
  const warnings: string[] = [];
  await remember({ ...last, file: saved.name, markdown, downloadId: saved.id }, warnings);
  return { path: `${last.dir}/${saved.name}`, warnings };
}

/** The file is already on disk by now, so a failure here is only a warning. */
async function remember(clip: LastClip, warnings: string[]): Promise<void> {
  try {
    await setLastClip(clip);
  } catch (error) {
    console.warn('[Web Clipper] clip not remembered', error);
    warnings.push(error instanceof Error ? error.message : String(error));
  }
}

interface SavedImages {
  body: string;
  anySaved: boolean;
  /** `known`, plus the images that were saved now. */
  known: Record<string, SavedFile>;
  nextNumber: number;
  warnings: string[];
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
