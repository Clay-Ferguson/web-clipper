import { beforeEach, describe, expect, it } from 'vitest';
import { linkImages, withoutImages } from '@/utils/assemble';
import { linkedUrls } from '@/utils/links';
import { trimTypedLineStarts } from '@/utils/line-starts';
import { toMarkdown } from '@/utils/markdown';
import { removeImages } from '@/utils/remove-images';
import { copySelection, selectedFieldText } from '@/utils/selection';

type Point = [Node, number];

function select(start: Point, end: Point) {
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  const range = document.createRange();
  range.setStart(...start);
  range.setEnd(...end);
  selection.addRange(range);
  return copySelection(selection);
}

function clipAll(html: string) {
  document.body.innerHTML = html;
  return select([document.body, 0], [document.body, document.body.childNodes.length])!;
}

const md = (html: string) => toMarkdown(clipAll(html).root, 'n');
const text = (selector: string) => document.querySelector(selector)!.firstChild!;

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('markdown', () => {
  it('converts headings, emphasis and absolute links', () => {
    expect(md('<h2>A title</h2><p>Some <b>bold</b>, <i>it</i> <del>old</del> <a href="/x?a=1">link</a></p>')).toBe(
      '## A title\n\nSome **bold**, *it* ~~old~~ [link](https://localhost:3000/x?a=1)\n',
    );
  });
  it('drops script links, scripts, hidden elements and buttons', () => {
    expect(md('<p>a <a href="javascript:x()">b</a></p><script>bad()</script><p style="display:none">hid</p><button>Copy</button>')).toBe('a b\n');
  });
  it('converts nested and task lists', () => {
    const out = md('<ul><li>number one<ul><li>number two</li></ul></li><li><input type="checkbox" checked> all done</li></ul>');
    expect(out).toMatch(/^- +number one\n +- +number two\n- +\[x\] +all done\n$/);
  });
  it('converts tables, including lists and pipes in cells', () => {
    const out = md('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody>\n<tr>\n<td>x|y</td>\n<td><ul><li>p</li><li>q</li></ul></td>\n</tr></tbody></table>');
    expect(out).toContain('| A   | B   |\n| --- | --- |');
    expect(out).toContain('x\\|y');
    expect(out).toMatch(/• p.*<br>.*• q/);
    expect(out).not.toContain('<table');
  });
  it('unwraps layout tables but keeps the data table inside', () => {
    const out = md('<table><tr><td>Navigation</td><td><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></td></tr></table>');
    expect(out).toMatch(/^Navigation\n\n\| A/);
    expect(out).toContain('| 1   | 2   |');
  });
  it('fences highlighted code and keeps its language and line breaks', () => {
    expect(md('<pre class="language-js"><span>let a</span> = 1;\n<b>b()</b></pre>')).toBe('```js\nlet a = 1;\nb()\n```\n');
    expect(md('<pre><code><div>one</div><div>two</div></code></pre>')).toBe('```\none\ntwo\n```\n');
  });
});

describe('short lines', () => {
  it('leaves out lines with fewer than 6 characters, not counting spaces', () => {
    expect(md('<div>A long comment</div><div>Reply</div><p>2 h</p><p>a b c d e</p><p>123456</p>')).toBe('A long comment\n\n123456\n');
    expect(md('<p>A long comment</p><ul><li>Like</li><li>Reply</li></ul><h3>FAQ</h3>')).toBe('A long comment\n');
    expect(md('<div><div>A long comment</div>Reply<div>Another comment</div>2h</div>')).toBe('A long comment\n\nAnother comment\n');
  });
  it('goes by the text of a link, not its address', () => {
    expect(md('<div>A long comment</div><div><a href="https://e.com/comment/1">2h</a></div>')).toBe('A long comment\n');
  });
  it('does not take a link that was left out for the one above', () => {
    expect(md('<div><a href="https://e.com/1">2h</a></div><p>A comment</p><p><a href="https://e.com/1">Some page</a></p>')).toBe(
      'A comment\n\n[Some page](https://e.com/1)\n',
    );
  });
  it('keeps short words within a line', () => {
    expect(md('<p>Do <b>not</b> <a href="https://e.com/1">do</a> it</p>')).toBe('Do **not** [do](https://e.com/1) it\n');
  });
  it('keeps pictures, tables and code', () => {
    expect(linkImages(md('<p>A comment</p><p><img src="/a.png"> hi</p>'), 'n', ['a.png'])).toBe('A comment\n\n![image](a.png) hi\n');
    expect(md('<p>A comment</p><pre>ls</pre>')).toBe('A comment\n\n```\nls\n```\n');
    expect(md('<p>A comment</p><table><tr><th>A</th><th>B</th></tr></table>')).toContain('| A   | B   |');
  });
  it('keeps a short list item that has a list below it', () => {
    expect(md('<ul><li>Fruit<ul><li>Red apples</li><li>Figs</li></ul></li></ul>')).toMatch(/^- +Fruit\n +- +Red apples\n$/);
  });
  it('counts an emoji as one character', () => {
    expect(md('<p>A comment</p><p>👍👍👍</p>')).toBe('A comment\n');
  });
  it('keeps everything when only short lines were selected', () => {
    expect(md('<p>Yes</p><p>No</p>')).toBe('Yes\n\nNo\n');
  });
});

describe('line starts', () => {
  const NBSP = '&nbsp;'.repeat(5);

  it('never starts a line of text with white space', () => {
    expect(md(`<p>${NBSP} First line<br>${NBSP}second line<br>\u200b\u2003 third line</p>`)).toBe(
      'First line  \nsecond line  \nthird line\n',
    );
    expect(md(`<div>First line</div><span> <span> ${NBSP} <div>  Second line</div></span></span>`)).toBe('First line\n\nSecond line\n');
  });
  it('does so inside lists and quotes, which keep their own indentation', () => {
    expect(md(`<ul><li>First line<br>${NBSP}second line<ul><li>${NBSP}nested item<p>${NBSP}more of it</p></li></ul></li></ul>`)).toBe(
      '-   First line  \n    second line\n    -   nested item\n\n        more of it\n',
    );
    expect(md(`<ol start="9"><li>${NBSP}item nine</li><li>item ten<br>${NBSP}goes on</li></ol>`)).toBe(
      '9.  item nine\n10.  item ten  \n     goes on\n',
    );
    expect(md(`<blockquote>First line<br>${NBSP}second line</blockquote>`)).toBe('> First line  \n> second line\n');
  });
  it('keeps the indentation of code, also in a list', () => {
    expect(md('<pre>  if x:\n    y\n\n\tz</pre>')).toBe('```\n  if x:\n    y\n\n\tz\n```\n');
    expect(md('<ul><li>An example<pre>if x:\n    y\n\tz</pre></li></ul>')).toBe(
      '-   An example\n\n    ```\n    if x:\n        y\n    \tz\n    ```\n',
    );
  });
  it('leaves no space where an image could not be kept', () => {
    const IMG = '<img src="/a.png">';
    const out = (html: string) => linkImages(md(html), 'n', [null]);
    expect(out(`<p>${IMG} Some text</p>`)).toBe('Some text\n');
    expect(out(`<p>${IMG}<br>${NBSP}Some text</p>`)).toBe('Some text\n');
    expect(out(`<p>Before</p><p><a href="https://e.com/1">${IMG} Some text</a></p>`)).toBe('Before\n\n[Some text](https://e.com/1)\n');
    expect(out(`<ul><li>${IMG}<div>Some text</div></li></ul>`)).toBe('-   Some text\n');
    expect(out(`<ul><li>${IMG}</li><li>Next item</li></ul>`)).toBe('-   \n-   Next item\n');
  });
  it('handles text typed as Markdown', () => {
    expect(trimTypedLineStarts('  a\n\tb\n- c\n  - d\n\n    e\nf\n    g\n```\n  h\n```\n  i')).toBe(
      'a\nb\n- c\n  - d\n\n    e\nf\ng\n```\n  h\n```\ni',
    );
  });
});

describe('repeated links', () => {
  const E = 'https://e.com';

  it('writes only the text of a link to an address that was linked before', () => {
    expect(md(`<p><a href="${E}/1">first link</a></p><p>some text</p><p><a href="${E}/1">Link Description</a></p>`)).toBe(
      `[first link](${E}/1)\n\nsome text\n\nLink Description (link above)\n`,
    );
  });
  it('keeps the text around it, and links to other addresses', () => {
    expect(md(`<p><a href="${E}/1">a</a>, <a href="${E}/1">b</a> and <a href="${E}/1#c">c</a>.</p>`)).toBe(
      `[a](${E}/1), b (link above) and [c](${E}/1#c).\n`,
    );
  });
  it('puts the note on the last line of a link around blocks', () => {
    const first = `<p><a href="${E}/1">a</a> some text</p>`;
    expect(md(`${first}<a href="${E}/1"><h3>A title</h3></a><p>next line</p>`)).toBe(
      `[a](${E}/1) some text\n\n### A title (link above)\n\nnext line\n`,
    );
    expect(md(`${first}<a href="${E}/1"><pre>x</pre></a><p>next line</p>`)).toBe(
      `[a](${E}/1) some text\n\n\`\`\`\nx\n\`\`\`\n\n(link above)\n\nnext line\n`,
    );
  });
  it('drops an empty link when a visible one has the same address', () => {
    expect(md(`<div><a href="${E}/1"></a><p><a href="${E}/1">Title</a></p><a href="${E}/1"> </a></div>`)).toBe(`[Title](${E}/1)\n`);
    expect(md(`<p>x <a href="${E}/1"></a></p>`)).toBe(`x[](${E}/1)\n`);
  });
  it('ignores links in code blocks, which are not written as links', () => {
    expect(md(`<pre><a href="${E}/1">x</a></pre><p><a href="${E}/1">the link</a></p>`)).toContain(`[the link](${E}/1)`);
  });
  it('does not repeat links the file already has', () => {
    const first = md(`<p><a href="${E}/a_(b)?c=1&d=2">a</a></p>`);
    const { root } = clipAll(`<p><a href="${E}/a_(b)?c=1&d=2">again</a> <a href="${E}/new">new</a></p>`);
    expect(toMarkdown(root, 'n', linkedUrls(first))).toBe(`again (link above) [new](${E}/new)\n`);
  });
  it('treats http and https as the same address, and always writes https', () => {
    const http = 'http://e.com/1';
    expect(md(`<p><a href="${http}">a</a>, <a href="${E}/1">b</a>, <a href="${http}">c</a></p>`)).toBe(
      `[a](${E}/1), b (link above), c (link above)\n`,
    );
    expect(md(`<p><a href="${http}">a</a></p><p><a href="${E}/1">b</a></p>`)).toBe(`[a b](${E}/1)\n`);
    expect(md(`<p><a href="${http}?to=http://x.com/">${http}</a></p>`)).toBe(`[${http}](${E}/1?to=http://x.com/)\n`);
    const { root } = clipAll(`<p><a href="${E}/1">again</a></p>`);
    expect(toMarkdown(root, 'n', linkedUrls(`[old](${http})`))).toBe('again (link above)\n');
  });
  it('finds the links in a file, but not images, empty links or plain addresses', () => {
    const file =
      `${E}/page  \nDATE\n\n[\n\n![a \\[1\\]](img/image-01.jpg)\n\n](${E}/1)\n\n[![b](${E}/b.png)](${E}/2 "title")\n\n` +
      `![c](${E}/c.png) [](${E}/3) [d](<${E}/4 5>) [e](${E}/1)`;
    expect(linkedUrls(file)).toEqual([`${E}/1`, `${E}/2`, `${E}/4 5`]);
  });
});

describe('back-to-back links', () => {
  const link = (content: string, path = '1') => `<a href="https://e.com/${path}">${content}</a>`;
  const IMG = '<img src="/a.jpg">';
  const PIC = '![image](img/1.jpg)';
  const TO = '(https://e.com/1)';
  const out = (html: string, linked: string[] = []) =>
    linkImages(toMarkdown(clipAll(html).root, 'n', linked), 'n', ['img/1.jpg']);

  it('puts a picture and the text below it in one link', () => {
    const expected = `[${PIC} Link Description]${TO}\n`;
    expect(out(`${link(`<div>${IMG}</div>`)}<p>${link('Link Description')}</p>`)).toBe(expected);
    expect(out(`<div>${link(IMG)}</div><div>${link('Link Description')}</div>`)).toBe(expected);
    expect(out(`<div>${link(IMG)}<p>${link('Link Description')}</p></div>`)).toBe(expected);
  });
  it('makes headings bold, and leaves the rest of a card outside the link', () => {
    expect(out(`<div><div>${link(IMG)}</div><div><h3>${link('A title')}</h3><p>About it</p></div></div>`)).toBe(
      `[${PIC} **A title**]${TO}\n\nAbout it\n`,
    );
    expect(out(`<h3>${link('A title')}</h3><p>${link('Read more')}</p>`)).toBe(
      `[**A title** Read more]${TO}\n`,
    );
  });
  it('writes any link on one line, with a space between the pieces', () => {
    expect(out(link(`<div>${IMG}</div>`))).toBe(`[${PIC}]${TO}\n`);
    expect(out(link(`${IMG}<span>A title</span>`))).toBe(`[${PIC} A title]${TO}\n`);
    expect(out(link(`<div>Number<br>one</div><p>number two</p><ul><li>number three</li><li>number four</li></ul>`))).toBe(
      `[Number one number two number three number four]${TO}\n`,
    );
    expect(out(link(`<h3><b>A title</b></h3><hr><pre>a\n  b</pre>`))).toBe(`[**A title** \`a b\`]${TO}\n`);
    expect(out(link(`<table><tr><th>a</th><th>b</th></tr><tr><td>c</td><td>d</td></tr></table>`))).toBe(`[a b c d]${TO}\n`);
    expect(out(`<a href="https://e.com/1" title="x\n\ny">a</a>`)).toBe(`[a](https://e.com/1 "x y")\n`);
  });
  it('puts a link around a heading inside the heading', () => {
    expect(out(`${link('<div><h3>Title</h3></div>')}<p>text</p>`)).toBe(`### [Title]${TO}\n\ntext\n`);
    expect(out(`<h3>${link('<div>Title</div>')}</h3>`)).toBe(`### [Title]${TO}\n`);
  });
  it('keeps links around blocks apart from what is around them', () => {
    expect(out(`<div>${link('<div>a</div>')}${link('<div>b</div>', '2')}text</div>`)).toBe(
      `[a]${TO}\n\n[b](https://e.com/2)\n\ntext\n`,
    );
    expect(out(`<ul><li>${link('<div>a</div><div>b</div>')}</li></ul>`)).toMatch(/^- +\[a b\]\(.*\)\n$/);
  });
  it('merges more than two', () => {
    expect(out(`<div>${link(IMG)}</div><h3>${link('A title')}</h3><p>${link('Read more')}</p>`)).toBe(
      `[${PIC} **A title** Read more]${TO}\n`,
    );
  });
  it('stays on one line within a sentence', () => {
    expect(out(`<p>See ${link('<b>this</b>')} ${link('page')}, ok</p>`)).toBe(`See [**this** page]${TO}, ok\n`);
    expect(out(`<p>${link(IMG)}${link('Title')} by me</p>`)).toBe(`[${PIC} Title]${TO} by me\n`);
    expect(out(`<p>${link('One')}${link('Two')}</p>`)).toBe(`[One Two]${TO}\n`);
  });
  it('merges past an empty link laid over the card', () => {
    expect(out(`<div>${link(IMG)}${link('')}<h3>${link('A title')}</h3></div>`)).toBe(
      `[${PIC} **A title**]${TO}\n`,
    );
  });
  it('does not merge when something is in between or the address differs', () => {
    expect(out(`<p>${link('a')}</p><hr><p>${link('b')}</p>`)).toBe(`[a]${TO}\n\n---\n\nb (link above)\n`);
    expect(out(`<p>${link('a')} | ${link('b')}</p>`)).toBe(`[a]${TO} | b (link above)\n`);
    expect(out(`<p>${link('a')} ${link('b', '2')} ${link('c')}</p>`)).toBe(
      `[a]${TO} [b](https://e.com/2) c (link above)\n`,
    );
  });
  it('does not pull a paragraph into a sentence, or merge items and cells', () => {
    expect(out(`<p>See ${link('a')}</p><p>${link('b')}</p>`)).toBe(`See [a]${TO}\n\nb (link above)\n`);
    expect(out(`<p>${link('a')}</p><p>${link('b')} is it</p>`)).toBe(`[a]${TO}\n\nb (link above) is it\n`);
    expect(out(`<ul><li>${link('a')}</li><li>${link('b')}</li></ul>`)).toMatch(/^- +\[a\]\(.*\)\n- +b \(link above\)\n$/);
    expect(out(`<table><tr><th>${link('a')}</th><th>${link('b')}</th></tr><tr><td>1</td><td>2</td></tr></table>`)).toContain(
      `| [a]${TO} | b (link above) |`,
    );
  });
  it('writes the note once when the merged link is itself a repeat', () => {
    expect(out(`<div>${link(IMG)}</div><p>${link('A title')}</p>`, ['https://e.com/1'])).toBe(
      `${PIC}\n\nA title (link above)\n`,
    );
  });
});

describe('partial selections', () => {
  it('cuts text at the selection edges', () => {
    document.body.innerHTML = '<p id="a">Hello worlds</p><p id="b">Second line</p>';
    const c = select([text('#a'), 6], [text('#b'), 6])!;
    expect(toMarkdown(c.root, 'n')).toBe('worlds\n\nSecond\n');
  });
  it('keeps code block, link and heading context', () => {
    document.body.innerHTML = '<pre id="a">x = 1\ny = 2\n</pre><a id="b" href="https://e.com/">some link</a><h3 id="c">Head line</h3>';
    expect(toMarkdown(select([text('#a'), 0], [text('#a'), 5])!.root, 'n')).toBe('```\nx = 1\n```\n');
    expect(toMarkdown(select([text('#b'), 0], [text('#b'), 4])!.root, 'n')).toBe('[some](https://e.com/)\n');
    expect(toMarkdown(select([text('#c'), 0], [text('#c'), 9])!.root, 'n')).toBe('### Head line\n');
  });
  it('keeps list numbering', () => {
    document.body.innerHTML = '<ol><li id="a">one</li><li id="b">two</li><li id="c">three</li></ol>';
    expect(toMarkdown(select([text('#b'), 0], [text('#c'), 5])!.root, 'n')).toMatch(/^2\. +two\n3\. +three\n$/);
  });
  it('keeps numbering when the first item is only touched at its end', () => {
    document.body.innerHTML = '<ol><li id="a">one</li><li id="b">two</li><li id="c">three</li></ol>';
    expect(toMarkdown(select([text('#a'), 3], [text('#c'), 5])!.root, 'n')).toMatch(/^2\. +two\n3\. +three\n$/);
  });
  it('rebuilds a table from selected rows or cells', () => {
    document.body.innerHTML = '<table><tbody><tr><td>0</td><td>0</td></tr><tr><td id="a">1</td><td id="b">2</td></tr></tbody></table>';
    expect(toMarkdown(select([text('#a'), 0], [text('#b'), 1])!.root, 'n')).toContain('| 1   | 2   |');
  });
  it('returns plain text from one list item or cell', () => {
    document.body.innerHTML = '<ul><li id="a">one <b id="b">two</b></li></ul>';
    expect(toMarkdown(select([text('#a'), 0], [text('#b'), 3])!.root, 'n')).toBe('one **two**\n');
  });
  it('ignores images next to the selection', () => {
    document.body.innerHTML = '<p id="a">text</p><p id="b"><img src="/x.png"></p>';
    const c = select([text('#a'), 0], [document.querySelector('#b')!, 0])!;
    expect(c.images).toHaveLength(0);
  });
  it('returns null for an empty selection', () => {
    document.body.innerHTML = '<p id="a">text</p>';
    expect(select([text('#a'), 1], [text('#a'), 1])).toBeNull();
  });
});

describe('images', () => {
  it('lists each image once and links it', () => {
    const c = clipAll('<p><img src="/a.png" alt="A [1]"><img src="/a.png" alt="again"><a href="/b"><img src="/b.png"></a></p>');
    expect(c.images.map((i) => i.url)).toEqual(['http://localhost:3000/a.png', 'http://localhost:3000/b.png']);
    const out = linkImages(toMarkdown(c.root, 'n'), 'n', ['image-01.png', 'https://e.com/b(1).png']);
    expect(out).toBe(
      '![A \\[1\\]](image-01.png)![again](image-01.png)[![image](https://e.com/b%281%29.png)](https://localhost:3000/b)\n',
    );
  });
  it('removes images that could not be kept', () => {
    const c = clipAll('<p>a <img src="data:,x" alt="q"> b</p>');
    expect(linkImages(toMarkdown(c.root, 'n'), 'n', [null])).toBe('a  b\n');
  });
  it('prefers the lazy URL over a placeholder', () => {
    const c = clipAll('<img src="data:image/gif;base64,R0" data-src="/real.jpg">');
    expect(c.images[0]!.url).toBe('http://localhost:3000/real.jpg');
  });
  it('drops tracking pixels', () => {
    expect(clipAll('<p>x<img src="/p.gif" width="1" height="1"></p>').images).toHaveLength(0);
  });
  it('matches memory by src for <img> and by shown file for <picture>', () => {
    document.body.innerHTML = '<img id="a" src="/a.png"><picture><img id="b" src="/b.png"></picture>';
    for (const id of ['a', 'b']) {
      Object.defineProperty(document.getElementById(id), 'currentSrc', { value: `http://localhost:3000/${id}-2x.png` });
    }
    const c = select([document.body, 0], [document.body, 2])!;
    expect(c.images[0]!.memoryUrls[0]).toBe('http://localhost:3000/a.png');
    expect(c.images[1]!.memoryUrls[0]).toBe('http://localhost:3000/b-2x.png');
  });
  it('uses the largest srcset candidate when nothing is loaded', () => {
    const c = clipAll('<img srcset="/s.png 100w, /l.png 900w, /m.png 400w">');
    expect(c.images[0]!.url).toBe('http://localhost:3000/l.png');
  });
  it('does not load anything into the live page', () => {
    const c = clipAll('<img src="/a.png">');
    expect(c.root.querySelector('img')!.hasAttribute('src')).toBe(false);
  });
});

describe('text fields', () => {
  it('reads selected text but never passwords', () => {
    document.body.innerHTML = '<textarea id="a">hello there</textarea><input id="b" type="password" value="secret">';
    const a = document.querySelector<HTMLTextAreaElement>('#a')!;
    a.setSelectionRange(0, 5);
    expect(selectedFieldText(a)).toBe('hello');
    const b = document.querySelector<HTMLInputElement>('#b')!;
    b.setSelectionRange(0, 3);
    expect(selectedFieldText(b)).toBe('');
  });
});

describe('without images', () => {
  const IMG = '<img src="/a.png" alt="alt text">';
  /** As clip.js does it, with the images taken out on Save. `edit` is what was changed in the editor. */
  const without = (html: string, edit = (text: string) => text, linked: string[] = []) => {
    const { root, images } = clipAll(html);
    const plain = root.cloneNode(true) as HTMLElement;
    removeImages(plain);
    const textLinks = linkedUrls(toMarkdown(plain, 'n', linked));
    const clip = withoutImages({ markdown: edit(toMarkdown(root, 'n', linked)), nonce: 'n', images, textLinks });
    expect(clip.images).toEqual([]);
    expect(clip.markdown).not.toContain('webclip-');
    return clip.markdown;
  };

  it('leaves out images, but not the text around them', () => {
    expect(without(`<p>one${IMG}two</p><figure>${IMG}<figcaption>A caption</figcaption></figure><p>${IMG}</p>`)).toBe(
      'one two\n\nA caption\n',
    );
  });
  it('leaves no empty links, list items or table cells out of place', () => {
    expect(without(`<p>Some text <a href="/x">${IMG}${IMG}</a></p><p><a href="/y">${IMG} A title</a></p>`)).toBe(
      'Some text\n\n[A title](https://localhost:3000/y)\n',
    );
    expect(without(`<ul><li>${IMG}</li><li>${IMG} An item</li></ul>`)).toBe('-   An item\n');
    expect(without(`<table><tr><th>Name</th><th>Photo</th></tr><tr><td>Maria</td><td>${IMG}</td></tr></table>`)).toMatch(
      /^\| Name \| Photo \|\n\| --- \| --- \|\n\| Maria \| +\|\n$/,
    );
  });
  it('has nothing to write when only a picture was selected', () => {
    expect(without(IMG).trim()).toBe('');
  });
  it('keeps words apart, and what else is in a link or list item', () => {
    expect(without(`<p>Some words${IMG}and more</p>`)).toBe('Some words and more\n');
    expect(without(`<h2><a href="/y">${IMG} A title</a></h2>`)).toMatch(/^## +\[A title\]\(https:\/\/localhost:3000\/y\)\n$/);
    expect(without(`<h2>${IMG}</h2><p>Some text</p>`)).toBe('Some text\n');
    expect(without(`<p>First text</p><h2>${IMG}</h2><p>Some text</p>`)).toBe('First text\n\nSome text\n');
    expect(without(`<p>Some words${IMG}${IMG}and more</p>`)).toBe('Some words and more\n');
    expect(without(`<ul><li><p>${IMG}</p><p>Some text</p></li><li>An item</li></ul>`)).toMatch(/^-   Some text\n\s*-   An item\n$/);
  });
  it('leaves bold text and links intact', () => {
    expect(without(`<p><b>${IMG} A title</b> and text</p>`)).toBe('**A title** and text\n');
    expect(without(`<p><b>A title ${IMG}</b> and text</p>`)).toBe('**A title** and text\n');
    expect(without(`<p><a href="/y"><b>${IMG} A title</b></a></p>`)).toBe('[**A title**](https://localhost:3000/y)\n');
    expect(without(`<p>Some text</p><p><b>${IMG}</b></p><p><b><a href="/y">${IMG}</a></b></p>`)).toBe('Some text\n');
  });
  it('keeps the address of an image that "(link above)" refers to', () => {
    expect(without(`<p><a href="/x">${IMG}</a></p><p>Some text</p><p><a href="/x">A title</a></p>`)).toBe(
      '[alt text](https://localhost:3000/x)\n\nSome text\n\nA title (link above)\n',
    );
  });
  it('leaves no "(link above)" of an image on its own', () => {
    const html = `<p>Some text</p><p><a href="/x">${IMG}</a></p><p>More text</p>`;
    expect(without(html, undefined, ['https://localhost:3000/x'])).toBe('Some text\n\nMore text\n');
  });
  it('keeps what was typed in the editor, and images that were in the file already', () => {
    const edit = (text: string) => `![old](img/image-01.png)\n\n- \n\n${text}\nmy note\n`;
    expect(without(`<p>Some text</p><p>${IMG}</p>`, edit)).toBe('![old](img/image-01.png)\n\n- \n\nSome text\n\nmy note\n');
  });
});
