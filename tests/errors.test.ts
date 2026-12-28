import { describe, expect, it } from 'vitest';
import { describeError, errorMessage, wrapError } from '@/utils/errors';

describe('errors', () => {
  it('finds the message of anything that is thrown', () => {
    expect(errorMessage(new Error('why'))).toBe('why');
    expect(errorMessage({ message: 'why' })).toBe('why');
    expect(errorMessage('why')).toBe('why');
    expect(errorMessage(undefined)).toBe('undefined');
  });

  it('describes the stack trace, extra properties and every cause', () => {
    const inner = Object.assign(new TypeError('inner'), { code: 42 });
    const text = describeError(wrapError('outer', inner));
    expect(text).toMatch(/^Error: outer: inner\n +at /);
    expect(text).toMatch(/\nCaused by: TypeError: inner\n +at /);
    expect(text).toContain('code: 42');
  });

  it('describes errors without a stack trace, and things that are not errors', () => {
    expect(describeError({ name: 'Odd', message: 'why' })).toBe('Odd: why');
    expect(describeError({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(describeError('why')).toBe('why');
  });

  it('survives an error that is its own cause', () => {
    const error = new Error('loop');
    error.cause = error;
    expect(describeError(error)).toContain('Caused by: Error: loop');
  });
});
