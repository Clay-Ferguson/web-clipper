import { describeError, errorMessage } from '@/utils/errors';
import { trimTypedLineStarts } from '@/utils/line-starts';
import { linkedUrls } from '@/utils/links';
import { toMarkdown } from '@/utils/markdown';
import { removeImages } from '@/utils/remove-images';
import { copySelection, selectedFieldText } from '@/utils/selection';
import type { ClipFailure, ClipImage, ClipResult } from '@/utils/types';

/** Injected on demand into the frame that holds the selection. */
export default defineUnlistedScript(async (): Promise<ClipResult | ClipFailure | null> => {
  try {
    return await clip();
  } catch (error) {
    return { message: errorMessage(error), details: describeError(error) };
  }
});

async function clip(): Promise<ClipResult | null> {
  const nonce = crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36);

  const fieldText = selectedFieldText(document.activeElement);
  if (fieldText.trim()) return { markdown: trimTypedLineStarts(fieldText.trimEnd()) + '\n', nonce, images: [] };

  const selection = window.getSelection();
  const content = selection && copySelection(selection);
  if (!content) return null;

  const linked = globalThis.webClipperLinkedUrls;
  let textLinks: string[] | undefined;
  if (content.images.length) {
    // Whether to save the images is only decided in the editor. See withoutImages().
    const plain = content.root.cloneNode(true) as HTMLElement;
    removeImages(plain);
    textLinks = linkedUrls(toMarkdown(plain, nonce, linked));
  }
  const markdown = toMarkdown(content.root, nonce, linked);
  await Promise.all(content.images.map(inlineBlob));
  return { markdown, nonce, images: content.images, textLinks };
}

/** blob: URLs belong to the page, so only this script can read them. */
async function inlineBlob(image: ClipImage): Promise<void> {
  if (!image.url.startsWith('blob:')) return;
  try {
    const blob = await (await fetch(image.url)).blob();
    image.url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    // The in-memory copy may still work.
  }
}
