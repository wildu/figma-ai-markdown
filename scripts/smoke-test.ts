/**
 * Smoke test — exercises the acceptance criteria that don't require a live
 * Figma file or HTTP layer. Asserts:
 *
 *   AC-1  Variable enumeration is complete (N × K)
 *   AC-2  Alias chain captured with primitive resolution
 *   AC-6  "Rules for AI" appears after the YAML header
 *   AC-7  Alphabetical quick reference table exists
 *   AC-8  Component missing combinations are explicit (or "all present")
 *   AC-9  Validation report is always present
 *   AC-10 Same input → byte-identical output (excluding generated_at)
 *   AC-11 Same input → same content_hash
 *   AC-12 Token ordering is stable
 *
 * Run with: npm run smoke
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPipeline } from '../src/pipeline.js';
import type { RawSnapshot } from '../src/core/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.resolve(__dirname, '..', 'fixtures', 'sample-snapshot.json');

let failed = 0;
function assert(cond: unknown, msg: string): void {
  if (!cond) {
    console.error('  ✗', msg);
    failed++;
  } else {
    console.log('  ✓', msg);
  }
}

function stripGeneratedAt(md: string): string {
  return md.replace(/^generated_at: .*$/m, 'generated_at: <REDACTED>');
}

function tokenPathsFromDtcg(obj: unknown, prefix = ''): string[] {
  if (!obj || typeof obj !== 'object') return [];
  const o = obj as Record<string, unknown>;
  if ('$value' in o && '$type' in o) return [prefix];
  const out: string[] = [];
  for (const k of Object.keys(o)) {
    out.push(...tokenPathsFromDtcg(o[k], prefix ? `${prefix}.${k}` : k));
  }
  return out;
}

function countModeCells(md: string): number {
  // The Quick Reference now has one row per token and a "Values" column whose
  // cell enumerates exactly that token's modes (e.g. "Light: `#fff`; Dark: `#000`").
  // We count "<mode>: " segments across all data rows.
  const start = md.indexOf('## Quick reference');
  if (start === -1) return 0;
  const end = md.indexOf('\n## ', start + 5);
  const slice = md.slice(start, end === -1 ? undefined : end);
  const rows = slice.split('\n').filter((l) => l.startsWith('| `'));
  let count = 0;
  for (const r of rows) {
    // Last column is the Values cell — count "Name: " separators.
    const cols = r.split('|');
    const values = cols[cols.length - 2] ?? '';
    const matches = values.match(/[A-Za-z][A-Za-z0-9_-]*:\s/g);
    count += matches ? matches.length : 0;
  }
  return count;
}

async function main(): Promise<void> {
  const raw = JSON.parse(await fs.readFile(FIXTURE, 'utf-8')) as RawSnapshot;

  console.log('• AC-10/11 determinism (two runs)');
  const a = runPipeline(raw, { now: () => '2026-06-03T00:00:00.000Z' });
  const b = runPipeline(raw, { now: () => '2099-12-31T23:59:59.999Z' });
  assert(a.contentHash === b.contentHash, `content_hash stable (${a.contentHash})`);
  assert(
    stripGeneratedAt(a.bundle) === stripGeneratedAt(b.bundle),
    'bundle byte-identical excluding generated_at',
  );
  assert(
    JSON.stringify(a.tokensJson) === JSON.stringify(b.tokensJson),
    'tokens.json identical',
  );
  assert(
    JSON.stringify(a.componentsJson) === JSON.stringify(b.componentsJson),
    'components.json identical',
  );

  console.log('• AC-1 token enumeration completeness');
  const expectedCells = raw.variables.reduce((acc, v) => {
    const col = raw.variableCollections.find((c) => c.id === v.collectionId);
    return acc + (col ? col.modes.length : 0);
  }, 0);
  const renderedCells = countModeCells(a.bundle);
  assert(
    renderedCells === expectedCells,
    `Quick reference enumerates exactly N×K = ${expectedCells} cells (saw ${renderedCells})`,
  );

  console.log('• AC-2 alias chain captured with primitive resolution');
  // The semantic token's name is "semantic/surface/primary"; its mode-dependent
  // primitive targets are "color/neutral/0" (Light) and "color/neutral/1000" (Dark).
  // The classification "primitive" comes from the *collection* name, not the path.
  assert(
    a.bundle.includes('semantic.surface.primary') &&
      a.bundle.includes('color.neutral.0') &&
      a.bundle.includes('color.neutral.1000'),
    'semantic alias renders both Light and Dark primitive targets',
  );
  // And the resolved primitives are surfaced as values, not just names:
  assert(
    a.bundle.includes('Resolved (Light): `#ffffff`') &&
      a.bundle.includes('Resolved (Dark): `#0a0a0a`'),
    'mode-dependent resolved values shown for semantic alias',
  );

  console.log('• AC-6 / AC-7 / AC-9 section ordering');
  const yamlEnd = a.bundle.indexOf('\n---', a.bundle.indexOf('---') + 3);
  const idxOverview = a.bundle.indexOf('## Overview');
  const idxRules = a.bundle.indexOf('## Rules for AI');
  const idxQref = a.bundle.indexOf('## Quick reference');
  const idxValidation = a.bundle.indexOf('## Validation report');
  assert(yamlEnd > 0, 'YAML header closes');
  assert(idxOverview > yamlEnd, 'Overview after YAML');
  assert(idxRules > idxOverview, 'Rules for AI after Overview');
  assert(idxQref > idxRules, 'Quick reference after Rules');
  assert(idxValidation > idxQref, 'Validation report present after token sections');

  console.log('• AC-8 component missing combinations explicit');
  // Button: 2 sizes × 2 variants × 2 states = 8 combos; fixture provides 7 → 1 missing
  assert(
    a.bundle.includes('The following combinations are **NOT defined**'),
    'Missing combinations are explicitly listed',
  );
  assert(
    a.bundle.includes('`size=md`') &&
      a.bundle.includes('`variant=secondary`') &&
      a.bundle.includes('`state=hover`'),
    'The specific missing combination (md, secondary, hover) appears in the list',
  );

  console.log('• AC-12 token ordering stable & alphabetical');
  const pathOrder = tokenPathsFromDtcg(a.tokensJson);
  const sorted = [...pathOrder].sort();
  assert(
    JSON.stringify(pathOrder) === JSON.stringify(sorted),
    `Tokens in tokens.json are alphabetical (${pathOrder.length} tokens)`,
  );

  if (failed > 0) {
    console.error(`\n${failed} check(s) failed.`);
    process.exit(1);
  }
  console.log(`\nAll smoke checks passed. content_hash=${a.contentHash}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
