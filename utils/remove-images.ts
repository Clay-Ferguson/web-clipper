/**
 * Takes out all images, to see what the Markdown would link to without them, along with links that
 * have nothing else in them, which would be written as "[](address)". Changes `root`.
 */
export function removeImages(root: HTMLElement): void {
  for (const image of Array.from(root.querySelectorAll('img'))) {
    const link = image.closest('a');
    // A space, or the words on both sides of it would become one.
    image.replaceWith(' ');
    if (link && !link.textContent!.trim() && !link.querySelector('img, input')) link.replaceWith(' ');
  }
}
