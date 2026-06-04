import { RawColor, CanonicalValue } from './types.js';

/** Canonical numeric format — float with up to 4 decimals, integer when possible. */
export function formatFloat(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round(n * 10000) / 10000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** 0-1 channel → 0-255 integer */
function ch(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

export function colorToHex(c: RawColor): string {
  const hex = (n: number) => ch(n).toString(16).padStart(2, '0');
  return `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`.toLowerCase();
}

export function colorAlpha(c: RawColor): number {
  return formatFloat(c.a);
}

export function colorToRgba(c: RawColor): string {
  return `rgba(${ch(c.r)}, ${ch(c.g)}, ${ch(c.b)}, ${formatFloat(c.a)})`;
}

export function canonicalizeColor(c: RawColor): CanonicalValue {
  return {
    type: 'COLOR',
    hex: colorToHex(c),
    alpha: colorAlpha(c),
    rgba: colorToRgba(c),
  };
}

export function canonicalizeFloat(n: number): CanonicalValue {
  return { type: 'FLOAT', value: formatFloat(n) };
}

/**
 * Convert a Figma name like "color/primitive/Blue/500" into a stable
 * dotted path "color.primitive.blue.500". This is used for sort order and
 * for the public token addressing in the rendered docs.
 *
 * We deliberately do NOT normalize away ALL casing differences here — naming
 * inconsistencies should be SURFACED in the validation report, not silently
 * fixed (spec §11.6).
 */
export function toTokenPath(rawName: string): string {
  return rawName
    .trim()
    .replace(/[\/]+/g, '.')
    .replace(/\s+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .toLowerCase();
}

/** Strict equality on token paths for naming-collision detection. */
export function normalizationKey(rawName: string): string {
  return rawName.trim().replace(/[\s\-_/]+/g, '').toLowerCase();
}

export function isColor(v: unknown): v is RawColor {
  return (
    typeof v === 'object' &&
    v !== null &&
    'r' in v &&
    'g' in v &&
    'b' in v &&
    'a' in v
  );
}
