import { TokenClass, RenderConfig } from './types.js';

export function classifyToken(
  collectionName: string,
  rawName: string,
  cfg: RenderConfig,
): TokenClass {
  const candidates = [
    `${collectionName}/${rawName}`,
    `${collectionName}.${rawName}`,
    rawName,
    collectionName,
  ];
  for (const s of candidates) {
    if (cfg.classification.primitivePattern.test(s)) return 'primitive';
    if (cfg.classification.semanticPattern.test(s)) return 'semantic';
    if (cfg.classification.componentPattern.test(s)) return 'component';
  }
  return 'unclassified';
}
