/**
 * Render the sample fixture into ./tmp/ for inspection.
 * Run with: npm run render:fixture
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPipeline } from '../src/pipeline.js';
import type { RawSnapshot } from '../src/core/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FIXTURE = path.join(ROOT, 'fixtures', 'sample-snapshot.json');
const OUT = path.join(ROOT, 'tmp');

async function main(): Promise<void> {
  const raw = JSON.parse(await fs.readFile(FIXTURE, 'utf-8')) as RawSnapshot;
  const bundle = runPipeline(raw, { now: () => '2026-06-03T00:00:00.000Z' });

  await fs.rm(OUT, { recursive: true, force: true });
  await fs.mkdir(path.join(OUT, 'split'), { recursive: true });

  await fs.writeFile(path.join(OUT, 'design-system.md'), bundle.bundle);
  await fs.writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(bundle.manifest, null, 2));
  await fs.writeFile(path.join(OUT, 'tokens.json'), JSON.stringify(bundle.tokensJson, null, 2));
  await fs.writeFile(
    path.join(OUT, 'components.json'),
    JSON.stringify(bundle.componentsJson, null, 2),
  );
  await fs.writeFile(path.join(OUT, 'report.json'), JSON.stringify(bundle.reportJson, null, 2));
  for (const s of bundle.splits) {
    await fs.writeFile(path.join(OUT, 'split', s.filename), `# ${s.title}\n\n${s.body}`);
  }

  console.log(`✓ Rendered into ${path.relative(process.cwd(), OUT)}`);
  console.log(`  content_hash: ${bundle.contentHash}`);
  console.log(`  short_hash:   ${bundle.shortHash}`);
  console.log(
    `  ${bundle.manifest.stats.tokenCount} tokens · ${bundle.manifest.stats.componentCount} components · ${bundle.manifest.stats.issueCount} issues`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
