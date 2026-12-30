export function errorMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' && message ? message : String(error);
}

/** An error that says what failed and why, and keeps the original for the error file. */
export function wrapError(what: string, error: unknown): Error {
  return new Error(`${what}: ${errorMessage(error)}`, { cause: error });
}

/** Names the file, since a clip can be several and Chrome's own errors do not say which. `path` is relative to Downloads. */
export function notWritten(path: string, error: unknown): Error {
  return wrapError(`Could not write Downloads/${path}`, error);
}

/** Everything there is to know about an error: message, stack trace, other properties, and what caused it. */
export function describeError(error: unknown, depth = 0): string {
  if (typeof error !== 'object' || error === null) return String(error);
  const { name, message, stack, cause } = error as Partial<Error>;
  if (message === undefined && stack === undefined) return toJson(error);

  const lines = [];
  // Chrome normally starts the stack trace with the name and message, but not always.
  if (!stack || !stack.includes(message ?? '')) lines.push(`${name ?? 'Error'}: ${message ?? ''}`);
  if (stack) lines.push(stack);
  const known = ['name', 'message', 'stack', 'cause'];
  for (const [key, value] of Object.entries(error)) {
    if (!known.includes(key)) lines.push(`${key}: ${toJson(value)}`);
  }
  if (cause !== undefined && depth < 10) lines.push('', `Caused by: ${describeError(cause, depth + 1)}`);
  return lines.join('\n');
}

function toJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}
