import type { Context } from 'hono';
import type { z } from 'zod';
import { AppError } from '../errors.js';

function fail(issues: z.core.$ZodIssue[]): never {
  const details = issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  throw new AppError('VALIDATION_ERROR', 400, 'Some fields are invalid.', details);
}

/** Parses and validates a JSON body; throws 400 VALIDATION_ERROR (TRD 3.2). */
export async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  // SEC-7: JSON-only bodies (a cross-site form cannot send application/json).
  if (!/^application\/json\b/i.test(c.req.header('content-type') ?? ''))
    throw new AppError('VALIDATION_ERROR', 400, 'Request body must be JSON.');
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new AppError('VALIDATION_ERROR', 400, 'Request body must be JSON.');
  }
  const result = schema.safeParse(raw);
  if (!result.success) fail(result.error.issues);
  return result.data;
}

export function parseValue<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) fail(result.error.issues);
  return result.data;
}
