import { InternalModel, NormalizedToken, CanonicalValue } from '../types.js';

/**
 * W3C Design Token Community Group format (draft).
 * https://design-tokens.github.io/community-group/format/
 *
 * Groups are nested objects; leaf nodes have `$value` and `$type`.
 * Modes are represented as `$extensions.modes.<modeName> = <value>`,
 * since the W3C draft does not yet standardize multi-mode tokens.
 */
export function renderTokensJson(model: InternalModel): unknown {
  const root: Record<string, unknown> = {};
  for (const t of model.tokens) {
    const segments = t.path.split('.');
    let cursor = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i]!;
      if (typeof cursor[seg] !== 'object' || cursor[seg] === null) cursor[seg] = {};
      cursor = cursor[seg] as Record<string, unknown>;
    }
    const leaf = segments[segments.length - 1]!;
    cursor[leaf] = tokenToDtcgLeaf(t, model.defaultModeName);
  }
  return root;
}

function tokenToDtcgLeaf(t: NormalizedToken, defaultMode: string): unknown {
  const modes: Record<string, unknown> = {};
  for (const [modeName, cell] of Object.entries(t.byMode)) {
    modes[modeName] = cell.value ? canonicalToDtcg(cell.value, t.type) : null;
  }
  const defaultCell = t.byMode[defaultMode] ?? Object.values(t.byMode)[0];
  const $value = defaultCell?.value ? canonicalToDtcg(defaultCell.value, t.type) : null;
  return {
    $type: dtcgType(t.type),
    $value,
    $description: t.description || undefined,
    $extensions: {
      'com.figma': {
        scopes: t.scopes,
        codeSyntax: t.codeSyntax,
        classification: t.classification,
        rawName: t.rawName,
        collection: t.collectionName,
      },
      modes,
    },
  };
}

function canonicalToDtcg(v: CanonicalValue, type: NormalizedToken['type']): unknown {
  switch (v.type) {
    case 'COLOR':
      return v.alpha === 1 ? v.hex : v.rgba;
    case 'FLOAT':
      return type === 'FLOAT' ? v.value : v.value;
    case 'STRING':
      return v.value;
    case 'BOOLEAN':
      return v.value;
  }
}

function dtcgType(t: NormalizedToken['type']): string {
  switch (t) {
    case 'COLOR':
      return 'color';
    case 'FLOAT':
      return 'number';
    case 'STRING':
      return 'string';
    case 'BOOLEAN':
      return 'boolean';
  }
}

export function renderComponentsJson(model: InternalModel): unknown {
  return {
    componentSets: model.componentSets.map((cs) => ({
      name: cs.name,
      description: cs.description,
      documentationLinks: cs.documentationLinks,
      variantProperties: cs.variantProperties,
      componentProperties: cs.componentProperties,
      presentCombinations: cs.presentCombinations,
      missingCombinations: cs.missingCombinations,
      codeConnectSrc: cs.codeConnectSrc,
    })),
    standaloneComponents: model.components
      .filter((c) => c.setId == null)
      .map((c) => ({
        name: c.name,
        description: c.description,
        documentationLinks: c.documentationLinks,
        codeConnectSrc: c.codeConnectSrc,
      })),
  };
}

export function renderReportJson(model: InternalModel): unknown {
  return {
    issueCount: model.validation.length,
    issues: model.validation,
  };
}
