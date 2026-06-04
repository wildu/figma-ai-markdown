import { createHash } from 'node:crypto';
import { InternalModel } from './types.js';

/**
 * Compute a SHA-256 over the canonical InternalModel.
 *
 * Determinism rules (spec §6.3):
 *  - Section order is fixed (the renderer enforces it).
 *  - Within sections, sort by full token path / name.
 *  - Floats already rounded to 4 decimals by the normalizer.
 *
 * To produce a stable hash regardless of object-key insertion order we
 * recursively sort object keys before JSON-stringifying. We exclude the
 * `generated_at` field from the hash (it's wall-clock and AC-10 says output
 * is byte-identical "excluding generated_at").
 */
export function canonicalHash(model: InternalModel): string {
  const canonical = canonicalize(model);
  const json = JSON.stringify(canonical);
  return createHash('sha256').update(json).digest('hex');
}

export function shortHash(full: string): string {
  return full.slice(0, 12);
}

function canonicalize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>).sort();
    for (const k of keys) {
      if (k === 'generatedAt' || k === 'generated_at') continue;
      out[k] = canonicalize((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}
