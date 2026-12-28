import { describeError, errorMessage } from './errors';
import { saveText } from './save';

export function errorReport(context: Record<string, string>, errors: unknown[]): string {
  const facts = Object.entries(context).map(([key, value]) => `${key}: ${value}`);
  const details = errors.map((error, i) => `--- Error ${i + 1} of ${errors.length} ---\n${describeError(error)}`);
  return [facts.join('\n'), ...details].join('\n\n') + '\n';
}

/**
 * Writes the errors to "<path>-error.txt" and returns a line for the message shown to the user.
 * Never throws: whatever goes wrong here must not hide the error that is being reported.
 */
export async function saveErrorFile(
  getPath: () => Promise<string>,
  getContext: () => Promise<Record<string, string>>,
  errors: unknown[],
): Promise<string> {
  try {
    const path = `${await getPath()}-error.txt`;
    const saved = await saveText(path, errorReport(await getContext(), errors));
    return `Details: Downloads/${path.slice(0, path.lastIndexOf('/') + 1)}${saved.name}`;
  } catch (error) {
    console.error('[Web Clipper] error file not saved', error);
    return `The error file could not be saved: ${errorMessage(error)}`;
  }
}
