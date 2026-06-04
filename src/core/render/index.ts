import { InternalModel, RenderConfig } from '../types.js';
import { canonicalHash, shortHash } from '../hash.js';
import { renderMarkdown, RenderedSplit } from './markdown.js';
import { renderTokensJson, renderComponentsJson, renderReportJson } from './json-sidecars.js';

export interface RenderedBundle {
  contentHash: string;
  shortHash: string;
  bundle: string;
  splits: RenderedSplit[];
  tokensJson: unknown;
  componentsJson: unknown;
  reportJson: unknown;
  manifest: {
    sourceFileId: string;
    sourceFileName: string;
    generatedAt: string;
    generatorVersion: string;
    contentHash: string;
    shortHash: string;
    modes: string[];
    defaultMode: string;
    stats: InternalModel['stats'];
  };
}

export function render(model: InternalModel, cfg: RenderConfig): RenderedBundle {
  const contentHash = canonicalHash(model);
  const short = shortHash(contentHash);
  const { bundle, splits } = renderMarkdown(model, cfg, contentHash);
  return {
    contentHash,
    shortHash: short,
    bundle,
    splits,
    tokensJson: renderTokensJson(model),
    componentsJson: renderComponentsJson(model),
    reportJson: renderReportJson(model),
    manifest: {
      sourceFileId: model.source.fileKey,
      sourceFileName: model.source.fileName,
      generatedAt: cfg.generatedAt,
      generatorVersion: cfg.generatorVersion,
      contentHash,
      shortHash: short,
      modes: model.modeNames,
      defaultMode: model.defaultModeName,
      stats: model.stats,
    },
  };
}
