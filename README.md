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

Select something, then right-click it and choose **Clip to Markdown**. The context menu is the only way to clip: the toolbar icon opens the editor instead (see below). A message in the top right corner of the page confirms that the file was written and where it is. Click it to dismiss it.

- Green: saved.
- Amber: saved, but something went wrong, such as an image that could not be saved.
- Red: not saved, and why.

The icon shows the same thing as a check mark or an exclamation mark (hover over it for the reason), since Chrome does not allow messages on some pages.

### Adding to a clip

To collect several selections in one file, clip the first one as usual, then right-click each of the others and choose **Append to last Clip**. Each is added to the end of the most recent clip, below a `---` line. If the selection comes from a page whose address is not in the file yet, that address goes on its own line at the top of the appended part. When there is more than one menu item to show, Chrome groups them under a **Web Clipper** submenu.

If the clip had no images and an appended selection does, the Markdown file is moved into its own folder first.

**Finish appending before you edit the file in another program.** Chrome extensions cannot read files, so appending writes the whole file again from the extension's own copy. Edits made elsewhere in the meantime are lost. Edits made in the extension's own editor are kept.

### Editing the last clip

Click the toolbar icon, or right-click anywhere on the page and choose **Edit Last Clip**, to open the most recent clip in a dialog over the page, in a fixed-width font. Change the text, then click **Save** (or press `Ctrl+S`) to write the file again, or **Cancel** (or press `Esc`) to close it without saving.

The editor shows the extension's own copy of the file, for the same reason as above: edits made to the file in another program are not shown, and saving overwrites them. If something is appended to the clip while the editor is open, saving is refused so that the appended part is not lost; open the editor again.

Chrome does not allow the editor on `chrome://` pages, the New Tab page, the Chrome Web Store, or the PDF viewer. There the toolbar icon shows a red exclamation mark instead; hover over it for the reason.

## Where files go

Set the folder in the extension's options (right-click the icon, **Options**). Chrome only lets extensions save inside the Downloads folder, so it is a path relative to that; the default is `web-clips`.

- No images: `web-clips/2026-11-29--15-04-05.md`
- With images: `web-clips/2026-11-29--15-04-05/`, holding the `.md` file and an `img` folder with `image-01.jpg`, `image-02.png`, ...

Each new file starts with two lines, followed by the content:

```md
https://somesite.com/whatever/page
2026-11-29 03:04:05 PM
```

## Short lines

Lines with fewer than 6 characters, not counting spaces, are left out, such as the "Reply" and "2h" that social media pages are full of. This goes for headings and list items too. Short words within a longer line are kept, and so are pictures, tables and code blocks. If you select nothing but short lines, they are all kept.

## Spaces at the start of a line

Markdown shows a line that starts with several spaces or a tab as code, so these are removed from every line of text. Only nested lists and code blocks are indented. This includes text clipped from a text field, so code selected there loses its indentation unless it is between ` ``` ` lines.

## Links

Each address is linked once per clip, including what is appended to it. Where the same address comes up again, only the text is written, followed by "(link above)":

```md
[Some page](https://somesite.com/page1) is worth reading.

More about it (link above)
```

Links to the same address that directly follow each other, such as a picture and the title below it, become a single link around both:

```md
[![image](img/image-01.jpg) Some page](https://somesite.com/page1)
```

A link is always written on one line, since many Markdown viewers do not recognize links with blank lines in them. If a page has several blocks inside a link, they are separated by a space, and headings among them become bold text.

They stay separate, with "(link above)", when they are in different list items or table cells, or when one of them is part of a sentence and the other is not.

Links are always written with `https://`, even if the page has `http://`, so that the two count as the same address. Apart from that, addresses have to match exactly: `page1` and `page1#comments` are different links.

## Images

Images already loaded by the page are taken from the browser's memory (`chrome.pageCapture`). Any that are not are downloaded once. If that fails too, the Markdown links to the original URL.

An image that is already in the clip's `img` folder is not saved again: the Markdown links to the existing file, also when it comes from an appended selection or another address. Only exact copies count, so the same picture in another size or format is saved separately, and so is the same image in another clip.

To see where each image came from, open `chrome://extensions`, click **service worker** on the extension's card, and look at the console after clipping.

## Limits

- Chrome does not allow clipping `chrome://` pages, the Chrome Web Store, or the PDF viewer.
- CSS background images, inline SVG, canvas and video are not saved.
- If Chrome asks where to save every file, turn off "Ask where to save each file before downloading" in Chrome's download settings.
