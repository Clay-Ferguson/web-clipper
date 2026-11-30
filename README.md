# Web Clipper

A Chrome Web Browser extension that saves the selected part of a web page as Markdown, with its images, in one click. Select what you want to save, then right-click the selection and click the "Web Clipper -> Clip to Markdown" menu item, to save the content into your Downloads Folder.

## Build and install

```bash
npm install
npm run build
```

In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose `.output/chrome-mv3`. After rebuilding, click the reload arrow on the extension's card.

Other scripts: `npm run dev` (auto-reload), `npm test`, `npm run typecheck`, `npm run zip`.

## Use

Select something, then click the toolbar icon, press `Alt+Shift+C`, or right-click and choose **Clip to Markdown**. A message in the top right corner of the page confirms that the file was written and where it is. Click it to dismiss it.

- Green: saved.
- Amber: saved, but something went wrong, such as an image that could not be saved.
- Red: not saved, and why.

The icon shows the same thing as a check mark or an exclamation mark (hover over it for the reason), since Chrome does not allow messages on some pages.

### Adding to a clip

To collect several selections in one file, clip the first one as usual, then right-click each of the others and choose **Append to last Clip**. Each is added to the end of the most recent clip, below a `---` line. Because there are two menu items, Chrome groups them under a **Web Clipper** submenu.

If the clip had no images and an appended selection does, the Markdown file is moved into its own folder first.

**Finish appending before you edit the file.** Chrome extensions cannot read files, so appending writes the whole file again from the extension's own copy. Edits made in the meantime are lost.

## Where files go

Set the folder in the extension's options (right-click the icon, **Options**). Chrome only lets extensions save inside the Downloads folder, so it is a path relative to that; the default is `web-clips`.

- No images: `web-clips/2026-11-29--15-04-05.md`
- With images: `web-clips/2026-11-29--15-04-05/`, holding the `.md` file and an `img` folder with `image-01.jpg`, `image-02.png`, ...

Each new file starts with two lines, followed by the content:

```md
https://somesite.com/whatever/page
2026-11-29 03:04:05 PM
```

## Images

Images already loaded by the page are taken from the browser's memory (`chrome.pageCapture`). Any that are not are downloaded once. If that fails too, the Markdown links to the original URL.

To see where each image came from, open `chrome://extensions`, click **service worker** on the extension's card, and look at the console after clipping.

## Limits

- Chrome does not allow clipping `chrome://` pages, the Chrome Web Store, or the PDF viewer.
- CSS background images, inline SVG, canvas and video are not saved.
- If Chrome asks where to save every file, turn off "Ask where to save each file before downloading" in Chrome's download settings.
