// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bytesToBase64 } from '@/utils/base64';
import { hashImage, resolveImage, sniff } from '@/utils/images';
import { readMhtmlImages } from '@/utils/mhtml';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const b64 = bytesToBase64(PNG);
const B = '----MultipartBoundary--abc----';
const mhtml = [
  'From: <Saved by Blink>', 'MIME-Version: 1.0', 'Content-Type: multipart/related;', '\ttype="text/html";', `\tboundary="${B}"`, '', '',
  `--${B}`, 'Content-Type: text/html', 'Content-Transfer-Encoding: quoted-printable', 'Content-Location: https://e.com/', '', '<p>=3D</p>', '',
  `--${B}`, 'Content-Type: image/png', 'Content-Transfer-Encoding: base64', 'Content-Location: https://cdn.com/a.png?x=1', '', b64.slice(0, 8), b64.slice(8), '',
  `--${B}`, 'Content-Type: image/svg+xml', 'Content-Transfer-Encoding: quoted-printable', 'Content-Location: https://cdn.com/b.svg', '', '<svg a=3D"1"=', '/>', '',
  `--${B}--`, '',
].join('\r\n');

afterEach(() => vi.unstubAllGlobals());

describe('readMhtmlImages', () => {
  it('reads base64 and quoted-printable images only', () => {
    const images = readMhtmlImages(new TextEncoder().encode(mhtml));
    expect([...images.keys()]).toEqual(['https://cdn.com/a.png?x=1', 'https://cdn.com/b.svg']);
    expect(images.get('https://cdn.com/a.png?x=1')).toEqual({ mime: 'image/png', base64: b64 });
    expect(atob(images.get('https://cdn.com/b.svg')!.base64)).toBe('<svg a="1"/>');
  });
  it('tolerates anything else', () => {
    expect(readMhtmlImages(new Uint8Array()).size).toBe(0);
  });
});

describe('resolveImage', () => {
  const image = { memoryUrls: ['https://cdn.com/a.png?x=1'], url: 'https://cdn.com/a-2x.png' };
  const respond = (body: BodyInit, type: string, status = 200) => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status, headers: { 'content-type': type } }));
    vi.stubGlobal('fetch', f);
    return f;
  };
  it('makes no request when the image is in memory', async () => {
    const f = respond('', 'image/png');
    const r = await resolveImage(image, readMhtmlImages(new TextEncoder().encode(mhtml)), 'https://e.com/');
    expect(r.source).toBe('memory');
    expect(f).not.toHaveBeenCalled();
  });
  it('downloads once otherwise, without cookies across sites', async () => {
    const f = respond(PNG, 'application/octet-stream');
    const r = await resolveImage(image, new Map(), 'https://e.com/');
    expect(r).toEqual({ source: 'download', data: { mime: 'image/png', base64: b64 } });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![1]!.credentials).toBe('omit');
    await resolveImage(image, new Map(), 'https://cdn.com/page');
    expect(f.mock.calls[1]![1]!.credentials).toBe('include');
  });
  it('rejects error pages and failures', async () => {
    respond('<html>', 'text/html');
    expect((await resolveImage(image, new Map(), '')).source).toBe('unavailable');
    respond(PNG, 'image/png', 403);
    expect((await resolveImage(image, new Map(), '')).source).toBe('unavailable');
  });
  it('decodes data URLs', async () => {
    const r = await resolveImage({ memoryUrls: [], url: `data:image/png;base64,${b64}` }, new Map(), '');
    expect(r).toEqual({ source: 'inline', data: { mime: 'image/png', base64: b64 } });
  });
  it('recognizes formats by content', () => {
    expect(sniff(PNG)).toBe('image/png');
    expect(sniff(new TextEncoder().encode('RIFF1234WEBP'))).toBe('image/webp');
    expect(sniff(new TextEncoder().encode('<html>'))).toBeNull();
  });
});

describe('hashImage', () => {
  it('is the SHA-256 of the image bytes', async () => {
    expect(await hashImage({ mime: 'image/png', base64: btoa('abc') })).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
