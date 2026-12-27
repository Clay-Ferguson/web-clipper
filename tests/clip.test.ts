import { beforeEach, describe, expect, it } from 'vitest';
import { linkImages } from '@/utils/assemble';
import { linkedUrls } from '@/utils/links';
import { toMarkdown } from '@/utils/markdown';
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
    expect(md('<h2>Title</h2><p>Some <b>bold</b>, <i>it</i> <del>old</del> <a href="/x?a=1">link</a></p>')).toBe(
      '## Title\n\nSome **bold**, *it* ~~old~~ [link](https://localhost:3000/x?a=1)\n',
    );
  });
  it('drops script links, scripts, hidden elements and buttons', () => {
    expect(md('<p>a <a href="javascript:x()">b</a></p><script>bad()</script><p style="display:none">hid</p><button>Copy</button>')).toBe('a b\n');
  });
  it('converts nested and task lists', () => {
    const out = md('<ul><li>one<ul><li>two</li></ul></li><li><input type="checkbox" checked> done</li></ul>');
    expect(out).toMatch(/^- +one\n +- +two\n- +\[x\] +done\n$/);
  });
  it('converts tables, including lists and pipes in cells', () => {
    const out = md('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody>\n<tr>\n<td>x|y</td>\n<td><ul><li>p</li><li>q</li></ul></td>\n</tr></tbody></table>');
    expect(out).toContain('| A   | B   |\n| --- | --- |');
    expect(out).toContain('x\\|y');
    expect(out).toMatch(/• p.*<br>.*• q/);
    expect(out).not.toContain('<table');
  });
  it('unwraps layout tables but keeps the data table inside', () => {
    const out = md('<table><tr><td>Nav</td><td><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></td></tr></table>');
    expect(out).toMatch(/^Nav\n\n\| A/);
    expect(out).toContain('| 1   | 2   |');
  });
  it('fences highlighted code and keeps its language and line breaks', () => {
    expect(md('<pre class="language-js"><span>let a</span> = 1;\n<b>b()</b></pre>')).toBe('```js\nlet a = 1;\nb()\n```\n');
    expect(md('<pre><code><div>one</div><div>two</div></code></pre>')).toBe('```\none\ntwo\n```\n');
  });
});

describe('repeated links', () => {
  const E = 'https://e.com';

  it('writes only the text of a link to an address that was linked before', () => {
    expect(md(`<p><a href="${E}/1">a</a></p><p>text</p><p><a href="${E}/1">Link Description</a></p>`)).toBe(
      `[a](${E}/1)\n\ntext\n\nLink Description (link above)\n`,
    );
  });
  it('keeps the text around it, and links to other addresses', () => {
    expect(md(`<p><a href="${E}/1">a</a>, <a href="${E}/1">b</a> and <a href="${E}/1#c">c</a>.</p>`)).toBe(
      `[a](${E}/1), b (link above) and [c](${E}/1#c).\n`,
    );
  });
  it('puts the note on the last line of a link around blocks', () => {
    const first = `<p><a href="${E}/1">a</a> text</p>`;
    expect(md(`${first}<a href="${E}/1"><h3>Title</h3></a><p>next</p>`)).toBe(
      `[a](${E}/1) text\n\n### Title (link above)\n\nnext\n`,
    );
    expect(md(`${first}<a href="${E}/1"><pre>x</pre></a><p>next</p>`)).toBe(
      `[a](${E}/1) text\n\n\`\`\`\nx\n\`\`\`\n\n(link above)\n\nnext\n`,
    );
  });
  it('drops an empty link when a visible one has the same address', () => {
    expect(md(`<div><a href="${E}/1"></a><p><a href="${E}/1">Title</a></p><a href="${E}/1"> </a></div>`)).toBe(`[Title](${E}/1)\n`);
    expect(md(`<p>x <a href="${E}/1"></a></p>`)).toBe(`x[](${E}/1)\n`);
  });
  it('ignores links in code blocks, which are not written as links', () => {
    expect(md(`<pre><a href="${E}/1">x</a></pre><p><a href="${E}/1">y</a></p>`)).toContain(`[y](${E}/1)`);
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
    expect(out(`<div><div>${link(IMG)}</div><div><h3>${link('Title')}</h3><p>About it</p></div></div>`)).toBe(
      `[${PIC} **Title**]${TO}\n\nAbout it\n`,
    );
    expect(out(`<h3>${link('Title')}</h3><p>${link('Read more')}</p>`)).toBe(
      `[**Title** Read more]${TO}\n`,
    );
  });
  it('writes any link on one line, with a space between the pieces', () => {
    expect(out(link(`<div>${IMG}</div>`))).toBe(`[${PIC}]${TO}\n`);
    expect(out(link(`${IMG}<span>Title</span>`))).toBe(`[${PIC} Title]${TO}\n`);
    expect(out(link(`<div>One<br>two</div><p>three</p><ul><li>four</li><li>five</li></ul>`))).toBe(
      `[One two three four five]${TO}\n`,
    );
    expect(out(link(`<h3><b>Title</b></h3><hr><pre>a\n  b</pre>`))).toBe(`[**Title** \`a b\`]${TO}\n`);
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
    expect(out(`<div>${link(IMG)}</div><h3>${link('Title')}</h3><p>${link('More')}</p>`)).toBe(
      `[${PIC} **Title** More]${TO}\n`,
    );
  });
  it('stays on one line within a sentence', () => {
    expect(out(`<p>See ${link('<b>this</b>')} ${link('page')}, ok</p>`)).toBe(`See [**this** page]${TO}, ok\n`);
    expect(out(`<p>${link(IMG)}${link('Title')} by me</p>`)).toBe(`[${PIC} Title]${TO} by me\n`);
    expect(out(`<p>${link('One')}${link('Two')}</p>`)).toBe(`[One Two]${TO}\n`);
  });
  it('merges past an empty link laid over the card', () => {
    expect(out(`<div>${link(IMG)}${link('')}<h3>${link('Title')}</h3></div>`)).toBe(
      `[${PIC} **Title**]${TO}\n`,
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
    expect(out(`<div>${link(IMG)}</div><p>${link('Title')}</p>`, ['https://e.com/1'])).toBe(
      `${PIC}\n\nTitle (link above)\n`,
    );
  });
});

describe('partial selections', () => {
  it('cuts text at the selection edges', () => {
    document.body.innerHTML = '<p id="a">Hello world</p><p id="b">Second line</p>';
    const c = select([text('#a'), 6], [text('#b'), 6])!;
    expect(toMarkdown(c.root, 'n')).toBe('world\n\nSecond\n');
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
