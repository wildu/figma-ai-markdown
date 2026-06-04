import { RawSnapshot, RenderConfig, DEFAULT_CLASSIFICATION } from './core/types.js';
import { normalize } from './core/normalize.js';
import { render, RenderedBundle } from './core/render/index.js';
import { FsStore } from './store/fs-store.js';

export const GENERATOR_VERSION = '0.1.0';

export interface PipelineOptions {
  includeHidden?: boolean;
  modesToInclude?: string[] | null;
  classification?: RenderConfig['classification'];
  now?: () => string;
}

export function buildRenderConfig(opts: PipelineOptions = {}): RenderConfig {
  const now = opts.now ?? (() => new Date().toISOString());
  return {
    generatorVersion: GENERATOR_VERSION,
    generatedAt: now(),
    includeHidden: opts.includeHidden ?? false,
    modesToInclude: opts.modesToInclude ?? null,
    classification: opts.classification ?? DEFAULT_CLASSIFICATION,
  };
}

export function runPipeline(snapshot: RawSnapshot, opts: PipelineOptions = {}): RenderedBundle {
  const cfg = buildRenderConfig(opts);
  const model = normalize(snapshot, cfg);
  return render(model, cfg);
}

export async function runAndPersist(
  snapshot: RawSnapshot,
  store: FsStore,
  opts: PipelineOptions = {},
): Promise<{ bundle: RenderedBundle; wroteNewVersion: boolean }> {
  try {
    const bundle = runPipeline(snapshot, opts);
    const { wroteNewVersion } = await store.commitSuccess(bundle);
    return { bundle, wroteNewVersion };
  } catch (err) {
    await store.commitFailure(err instanceof Error ? err.message : String(err));
    throw err;
  }
}
