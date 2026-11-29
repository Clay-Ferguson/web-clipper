import { linkImages } from './assemble';
import { textToBase64 } from './base64';
import { extensionFor, type ResolvedImage } from './images';
import { getLastClip, setLastClip } from './last-clip';
import { fileExists, removeFile, saveFile, type SavedFile } from './save';
import type { ClipResult } from './types';

/** Images go in this folder, next to the Markdown file. */
const IMAGE_DIR = 'img';

/** Saves a clip as a new file, in its own folder if it has images. */
export async function writeNewClip(
  clip: ClipResult,
  resolved: ResolvedImage[],
  folder: string,
  name: string,
  header: string,
): Promise<void> {
  const ownDir = `${folder}/${name}`;
  const images = await saveImages(clip, resolved, ownDir, 1);
  const dir = images.anySaved ? ownDir : folder;
  const markdown = header + images.body;

  const saved = await saveMarkdown(`${dir}/${name}.md`, markdown, 'uniquify');
  await setLastClip({
    dir,
    file: saved.name,
    ownFolder: images.anySaved,
    markdown,
    nextImage: 1 + clip.images.length,
    downloadId: saved.id,
  });
}

/** Adds a clip to the end of the last file, moving it to its own folder if images require one. */
export async function appendToLastClip(clip: ClipResult, resolved: ResolvedImage[]): Promise<void> {
  const last = await getLastClip();
  if (!last) throw new Error('There is no clip to append to yet.');
  if (!(await fileExists(last.downloadId))) {
    throw new Error('The last clip was moved or deleted. Save a new clip first.');
  }

  const ownDir = last.ownFolder ? last.dir : `${last.dir}/${last.file.replace(/\.md$/, '')}`;
  const images = await saveImages(clip, resolved, ownDir, last.nextImage);
  const move = images.anySaved && !last.ownFolder;
  const dir = move ? ownDir : last.dir;
  // Without the blank line above it, "---" would turn the previous line into a heading.
  const markdown = `${last.markdown.trimEnd()}\n\n---\n\n${images.body}`;

  const saved = await saveMarkdown(`${dir}/${last.file}`, markdown, move ? 'uniquify' : 'overwrite');
  await setLastClip({
    dir,
    file: saved.name,
    ownFolder: last.ownFolder || move,
    markdown,
    nextImage: last.nextImage + clip.images.length,
    downloadId: saved.id,
  });
  // Only once the new copy is safely on disk.
  if (move && !(await removeFile(last.downloadId))) {
    throw new Error(`Appended, but the old copy could not be removed: ${last.dir}/${last.file}`);
  }
}

async function saveImages(
  clip: ClipResult,
  resolved: ResolvedImage[],
  dir: string,
  firstNumber: number,
): Promise<{ body: string; anySaved: boolean }> {
  let anySaved = false;
  const targets = await Promise.all(
    clip.images.map(async (image, i) => {
      const data = resolved[i]?.data;
      const extension = data && extensionFor(data);
      if (data && extension) {
        const number = String(firstNumber + i).padStart(2, '0');
        try {
          // Chrome changes the name rather than overwrite, so link to what it used.
          const saved = await saveFile(`${dir}/${IMAGE_DIR}/image-${number}.${extension}`, data, 'uniquify');
          anySaved = true;
          return `${IMAGE_DIR}/${saved.name}`;
        } catch (error) {
          console.warn('[Web Clipper] image not saved', image.url, error);
        }
      }
      return /^https?:/.test(image.url) ? image.url : null;
    }),
  );
  return { body: linkImages(clip.markdown, clip.nonce, targets), anySaved };
}

function saveMarkdown(path: string, markdown: string, conflict: 'uniquify' | 'overwrite'): Promise<SavedFile> {
  return saveFile(path, { mime: 'text/markdown', base64: textToBase64(markdown) }, conflict);
}
