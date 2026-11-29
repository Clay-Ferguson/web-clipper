# Web Clipper

A Chrome extension that saves the selected part of a web page as Markdown, with its images, in one click.

## Build and install

```bash
npm install
npm run build
```

In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose `.output/chrome-mv3`. After rebuilding, click the reload arrow on the extension's card.

Other scripts: `npm run dev` (auto-reload), `npm test`, `npm run typecheck`, `npm run zip`.

## Use

Select something, then click the toolbar icon, press `Alt+Shift+C`, or right-click and choose **Clip selection to Markdown**. A check mark on the icon means it was saved. An exclamation mark means it was not; hover over the icon for the reason.

## Where files go

Set the folder in the extension's options (right-click the icon, **Options**). Chrome only lets extensions save inside the Downloads folder, so it is a path relative to that; the default is `web-clips`.

- No images: `web-clips/2026-11-29--15-04-05--page-title.md`
- With images: `web-clips/2026-11-29--15-04-05--page-title/`, holding the `.md` file and `image-01.jpg`, `image-02.png`, ...

## Images

Images already loaded by the page are taken from the browser's memory (`chrome.pageCapture`). Any that are not are downloaded once. If that fails too, the Markdown links to the original URL.

To see where each image came from, open `chrome://extensions`, click **service worker** on the extension's card, and look at the console after clipping.

## Limits

- Chrome does not allow clipping `chrome://` pages, the Chrome Web Store, or the PDF viewer.
- CSS background images, inline SVG, canvas and video are not saved.
- If Chrome asks where to save every file, turn off "Ask where to save each file before downloading" in Chrome's download settings.
