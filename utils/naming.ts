const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD--HH-MM-SS in local time. */
export function timestamp(d: Date): string {
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `--${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
  );
}

export function slug(title: string): string {
  const words = title
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  const chars = Array.from(words);
  if (chars.length <= 60) return words;
  const cut = chars.slice(0, 60).join('');
  const lastDash = cut.lastIndexOf('-');
  return lastDash > 30 ? cut.slice(0, lastDash) : cut;
}

export function clipName(date: Date, title: string): string {
  const s = slug(title);
  return s ? `${timestamp(date)}--${s}` : timestamp(date);
}

export function frontMatter(title: string, url: string, date: Date): string {
  const offset = -date.getTimezoneOffset();
  const zone = `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  const local = timestamp(date).replace('--', 'T').replace(/T(\d+)-(\d+)-(\d+)$/, 'T$1:$2:$3');
  // A JSON string is also a valid YAML string.
  return `---\ntitle: ${JSON.stringify(title)}\nsource: ${JSON.stringify(url)}\nclipped: ${local}${zone}\n---\n\n`;
}
