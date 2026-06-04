import type { RawSnapshot } from '../core/types.js';

/**
 * Minimal hand-rolled validation — fails fast with a clear message if the
 * payload is missing a required key. Strict enough to catch ingester bugs;
 * not strict enough to reject every malformed branch (we accept extra fields).
 */
export function validateRawSnapshot(body: unknown): RawSnapshot {
  if (!body || typeof body !== 'object') throw new Error('body must be a JSON object');
  const b = body as Record<string, unknown>;

  const required: string[] = [
    'source',
    'variableCollections',
    'variables',
    'paintStyles',
    'textStyles',
    'effectStyles',
    'gridStyles',
    'components',
    'componentSets',
  ];
  for (const key of required) {
    if (!(key in b)) throw new Error(`Missing required field: ${key}`);
  }

  const source = b.source as Record<string, unknown>;
  if (typeof source.fileKey !== 'string' || typeof source.fileName !== 'string') {
    throw new Error('source.fileKey and source.fileName must be strings');
  }

  for (const arrField of required.slice(1)) {
    if (!Array.isArray(b[arrField])) throw new Error(`${arrField} must be an array`);
  }

  return body as RawSnapshot;
}
