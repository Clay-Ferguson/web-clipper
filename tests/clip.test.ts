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
      '## Title\n\nSome **bold**, *it* ~~old~~ [link](http://localhost:3000/x?a=1)\n',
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
    const c = clipAll(`<a href="${E}/1"><div><img src="/a.jpg"></div></a><p><a href="${E}/1">Link Description</a></p>`);
    expect(linkImages(toMarkdown(c.root, 'n'), 'n', ['img/image-01.jpg'])).toBe(
      `[\n\n![image](img/image-01.jpg)\n\n](${E}/1)\n\nLink Description (link above)\n`,
    );
  });
  it('keeps the text around it, and links to other addresses', () => {
    expect(md(`<p><a href="${E}/1">a</a>, <a href="${E}/1">b</a> and <a href="${E}/1#c">c</a>.</p>`)).toBe(
      `[a](${E}/1), b (link above) and [c](${E}/1#c).\n`,
    );
  });
  it('puts the note on the last line of a link around blocks', () => {
    const first = `<p><a href="${E}/1">a</a></p>`;
    expect(md(`${first}<a href="${E}/1"><h3>Title</h3></a><p>next</p>`)).toBe(
      `[a](${E}/1)\n\n### Title (link above)\n\nnext\n`,
    );
    expect(md(`${first}<a href="${E}/1"><pre>x</pre></a><p>next</p>`)).toBe(
      `[a](${E}/1)\n\n\`\`\`\nx\n\`\`\`\n\n(link above)\n\nnext\n`,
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
  it('finds the links in a file, but not images, empty links or plain addresses', () => {
    const file =
      `${E}/page  \nDATE\n\n[\n\n![a \\[1\\]](img/image-01.jpg)\n\n](${E}/1)\n\n[![b](${E}/b.png)](${E}/2 "title")\n\n` +
      `![c](${E}/c.png) [](${E}/3) [d](<${E}/4 5>) [e](${E}/1)`;
    expect(linkedUrls(file)).toEqual([`${E}/1`, `${E}/2`, `${E}/4 5`]);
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
      '![A \\[1\\]](image-01.png)![again](image-01.png)[![image](https://e.com/b%281%29.png)](http://localhost:3000/b)\n',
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
