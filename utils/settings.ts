export const DEFAULT_FOLDER = 'web-clips';

/** Chrome only saves below the Downloads folder. Returns an error, or null. */
export function folderError(folder: string): string | null {
  if (!folder.trim()) return 'Enter a folder name.';
  if (/^([/\\~]|[a-z]:)/i.test(folder.trim())) {
    return 'Chrome extensions can only save inside your Downloads folder, so this must be a relative path such as "web-clips".';
  }
  for (const part of normalizeFolder(folder).split('/')) {
    if (part.startsWith('.') || part.endsWith('.')) return 'Folder names cannot start or end with a dot.';
    if (/[<>:"|?*\\\u0000-\u001f]/.test(part)) return 'Folder names cannot contain < > : " | ? * or \\.';
  }
  return null;
}

export function normalizeFolder(folder: string): string {
  return folder
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean)
    .join('/');
}

export async function getFolder(): Promise<string> {
  const { folder } = await browser.storage.sync.get('folder');
  return typeof folder === 'string' && !folderError(folder) ? normalizeFolder(folder) : DEFAULT_FOLDER;
}

export async function setFolder(folder: string): Promise<void> {
  await browser.storage.sync.set({ folder: normalizeFolder(folder) });
}

/** Whether "Include MHTML File" in the editor was checked when it was last changed. */
export async function getIncludePage(): Promise<boolean> {
  const { includePage } = await browser.storage.sync.get('includePage');
  return includePage === true;
}

export async function setIncludePage(includePage: boolean): Promise<void> {
  await browser.storage.sync.set({ includePage });
}
