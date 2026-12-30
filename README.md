# Web Clipper

A Chrome Web Browser extension that saves the selected part of a web page as Markdown, with a copy of the whole page. The Markdown is for searching, and the copy shows the page as it was, with its images and layout. The images are saved separately too, unless you turn that off (see [Images](#images)). Select what you want to save, then right-click the selection and click the "Web Clipper -> Markdown: New Clip" menu item. The Markdown opens in an editor, where you can check it and add notes. Check **Include MHTML File** if you want the copy of the whole page too, then click **Save** to save into your Downloads Folder.

## Build and install

```bash
npm install
npm run build
```

Or run `./build.sh`, which also runs the type check and the tests first, and stops if either fails.

In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose `.output/chrome-mv3`. After rebuilding, click the reload arrow on the extension's card.

Other scripts: `npm run dev` (auto-reload), `npm test`, `npm run typecheck`, `npm run zip`.

## Use

Select something, then right-click it and choose **Markdown: New Clip**. The Markdown opens in an editor over the page, so you can see what is about to be saved, change it, and add notes of your own. Click **Save** (or press `Ctrl+S`) to save the clip, or **Cancel** (or press `Esc`) to drop it. Nothing is written until you click **Save**.

To save a copy of the whole page as well, check **Include MHTML File** below the text before you click **Save**. It is unchecked each time the editor opens. The copy is made when you click **Save**. See [Page copies](#page-copies).

Next to it is **Save Images**, for the images in the selection. It is checked each time the editor opens; uncheck it to save the Markdown without them. See [Images](#images).

The context menu is the only way to clip: the toolbar icon opens the last clip in the editor instead (see [Editing the last clip](#editing-the-last-clip)). A message in the top right corner of the page confirms that the file was written and where it is. Click it to dismiss it.

- Green: saved.
- Amber: saved, but something went wrong, such as a page copy or an image that could not be saved.
- Red: not saved, and why.

If there was an error, everything known about it is also written to a file next to the clip (see [Error files](#error-files)), and the message says where.

The icon shows the same thing as a check mark or an exclamation mark (hover over it for the reason), since Chrome does not allow messages on some pages.

### Saving the entire page

Right-click anywhere on the page and choose **MHTML: Save Entire Page** to save the whole page as a single `.mhtml` file, without Markdown. Nothing needs to be selected, and a selection makes no difference. See [Page copies](#page-copies) for what is in the file.

It is separate from your clips: **Markdown: Append to Last Clip** and **Markdown: Edit Last Clip** still work on the last clip you made.

### Adding to a clip

To collect several selections in one file, clip the first one as usual, then right-click each of the others and choose **Markdown: Append to Last Clip**. The editor opens here too, with the whole file: the selection is added to the end of the most recent clip, below a `---` line. The file stays as it was until you click **Save**. If the selection comes from a page whose address is not in the file yet, that address goes on its own line at the top of the appended part. Chrome groups the extension's menu items under a **Web Clipper** submenu.

If you check **Include MHTML File**, the copy of the page is updated too, or a new one is added if there is none for that address yet (see [Page copies](#page-copies)).

If the clip does not have its own folder yet and an appended selection needs one, the Markdown file is moved into it first.

**Finish appending before you edit the file in another program.** Chrome extensions cannot read files, so appending writes the whole file again from the extension's own copy. Edits made elsewhere in the meantime are lost. Edits made in the extension's own editor are kept.

### Editing the last clip

Click the toolbar icon, or right-click anywhere on the page and choose **Markdown: Edit Last Clip**, to open the most recent clip in a dialog over the page, in a fixed-width font. Change the text, then click **Save** (or press `Ctrl+S`) to write the file again, or **Cancel** (or press `Esc`) to close it without saving.

The editor shows the extension's own copy of the file, for the same reason as above: edits made to the file in another program are not shown, and saving overwrites them. If the clip is saved from another tab while the editor is open, saving is refused so that nothing from there is lost; open the editor again, or append the selection again.

Chrome does not allow the editor on `chrome://` pages, the New Tab page, the Chrome Web Store, or the PDF viewer. There the toolbar icon shows a red exclamation mark instead; hover over it for the reason.

## Options

Right-click the toolbar icon and choose **Options**. Click **Save** after making changes; they apply from the next clip on.

- **Save clips to this folder inside Downloads**: Chrome only lets extensions save inside the Downloads folder, so this is a path relative to that. The default is `web-clips`.

## Where files go

A clip is a single file, such as `web-clips/2026-11-29--15-04-05.md`, unless it comes with a page copy or images. Then it gets its own folder, such as `web-clips/2026-11-29--15-04-05/`, with:

- `2026-11-29--15-04-05.md`: the selection as Markdown.
- `2026-11-29--15-04-05.mhtml`: a copy of the whole page. Only if you checked **Include MHTML File**.
- `img`: the images in the selection, as `image-01.jpg`, `image-02.png`, ... Only if **Save Images** was checked.

**HMTML: Save Entire Page** saves only `web-clips/2026-11-29--15-04-05.mhtml`, without a folder.

If something went wrong, there is also a `2026-11-29--15-04-05-error.txt` (see [Error files](#error-files)).

Each new file starts with two lines, followed by the content:

```md
https://somesite.com/whatever/page
2026-11-29 03:04:05 PM
```

## Page copies

Markdown cannot show borders, columns and other layout, so it is not always clear what belongs together, such as which phone number goes with which name. For those cases, check **Include MHTML File** in the editor to save a copy of the page as it is at that moment along with the clip. Open the `.mhtml` file in Chrome to see it.

- It is the whole page, not just the selection, including anything private that was on it.
- It is saved exactly as Chrome writes it, so it has its own copies of the images. It works offline, but not everything on the page can be clicked, since scripts do not run in it.
- Parts of the page that had not been loaded yet are missing.
- There is one copy for each address. Appending with **Include MHTML File** checked overwrites the copy from the same address, if the clip has one. From another address, it adds a file: `...-02.mhtml` for the second address, `...-03.mhtml` for the third, and so on.
- Addresses have to match exactly: `page1` and `page1#comments` are different.
- If the copy for a clip cannot be saved, the Markdown still is, and the message says why. This happens with pages over about 47 MB.
- Chrome hands the copy over as a temporary file of its own, and sometimes deletes that before it can be read. The page is then captured again, up to 3 more times.

## Error files

The message on the page names the file that could not be written and shows Chrome's own error message. When a clip, a page, or an edit could not be saved, or was saved with an error, the full details are also written to a text file. It has the same name as the clip's other files, but ends in `-error.txt` instead of `.md` or `.mhtml`. It contains:

- What you clicked, when, and how long it took to fail.
- The address of the page when you clicked and when the error was reported, and whether the page was still loading by then.
- The versions of the extension and of Chrome.
- Each error with its stack trace, and the error that caused it. Chrome's own errors often have little more than a message.

If the clip itself was not saved, the error file is on its own in the clips folder, or next to the last clip if you were appending to it or editing it. Error files are never overwritten: another error for the same clip is saved as `...-error (1).txt`. If even the error file cannot be saved, the message says so.

You get an error file for simple mistakes too, such as clipping when nothing is selected. Not being able to open the editor only gives a message, and so does an image that could not be downloaded.

## Short lines

Lines with fewer than 6 characters, not counting spaces, are left out, such as the "Reply" and "2h" that social media pages are full of. This goes for headings and list items too. Short words within a longer line are kept, and so are tables, code blocks and any pictures in the Markdown. If you select nothing but short lines, they are all kept.

## Spaces at the start of a line

Markdown shows a line that starts with several spaces or a tab as code, so these are removed from every line of text. Only nested lists and code blocks are indented. This includes text clipped from a text field, so code selected there loses its indentation unless it is between ` ``` ` lines.

## Links

Each address is linked once per clip, including what is appended to it. Where the same address comes up again, only the text is written, followed by "(link above)":

```md
[Some page](https://somesite.com/page1) is worth reading.

More about it (link above)
```

Links to the same address that directly follow each other, such as a picture and the title below it, become a single link around both (here with **Save Images** checked):

```md
[![image](img/image-01.jpg) Some page](https://somesite.com/page1)
```

A link is always written on one line, since many Markdown viewers do not recognize links with blank lines in them. If a page has several blocks inside a link, they are separated by a space, and headings among them become bold text.

They stay separate, with "(link above)", when they are in different list items or table cells, or when one of them is part of a sentence and the other is not.

Links are always written with `https://`, even if the page has `http://`, so that the two count as the same address. Apart from that, addresses have to match exactly: `page1` and `page1#comments` are different links.

## Images

The images in the selection are saved in an `img` folder and shown in the Markdown, as long as **Save Images** is checked in the editor. It is checked each time the editor opens.

The images are saved when you click **Save**. Until then they have placeholders in the text, such as `![photo](webclip-1x2y3z-0-image)`, which become links to the files. Leave the placeholders as they are, or delete an image's whole `![...](...)` to leave that image out.

If you uncheck **Save Images**, the placeholders stay visible in the editor, but they are taken out of the text when you click **Save**. The images are then only in the [page copy](#page-copies), if you include one. Links with nothing but an image in them are left out too, unless a "(link above)" refers to them: those keep the image's description as their text. When appending, this only concerns the selection being added, not images that are already in the file.

Images already loaded by the page are taken from the browser's memory (`chrome.pageCapture`). Any that are not are downloaded once. If that fails too, the Markdown links to the original URL.

An image that is already in the clip's `img` folder is not saved again: the Markdown links to the existing file, also when it comes from an appended selection or another address. Only exact copies count, so the same picture in another size or format is saved separately, and so is the same image in another clip.

To see where each image came from, open `chrome://extensions`, click **service worker** on the extension's card, and look at the console after clipping.

## Limits

- Chrome does not allow clipping `chrome://` pages, the Chrome Web Store, or the PDF viewer.
- CSS background images, inline SVG, canvas and video are left out of the Markdown and the `img` folder.
- Some pages reload themselves every few minutes, which clears the selection. If that happens before the selection was read, a message says so: select it again. Text that is already in the editor is lost if the page reloads before you click **Save**.
- If Chrome asks where to save every file, turn off "Ask where to save each file before downloading" in Chrome's download settings.
