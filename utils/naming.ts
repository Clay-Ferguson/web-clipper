const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD--HH-MM-SS in local time. */
export function timestamp(d: Date): string {
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `--${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
  );
}

/** YYYY-MM-DD HH:MM:SS AM/PM in local time. */
export function displayDate(d: Date): string {
  const day = timestamp(d).split('--')[0];
  const time = [d.getHours() % 12 || 12, d.getMinutes(), d.getSeconds()].map(pad).join(':');
  return `${day} ${time} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

/** The lines at the top of a new file: where it came from, and when. */
export function clipHeader(url: string, date: Date): string {
  // Two trailing spaces are a Markdown line break; without them both lines render as one.
  return `${url ? `${url}  \n` : ''}${displayDate(date)}\n\n`;
}
