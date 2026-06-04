import {
  RawSnapshot,
  RawVariable,
  RawVariableValue,
  InternalModel,
  NormalizedToken,
  NormalizedComponentSet,
  NormalizedComponent,
  NormalizedTextStyle,
  NormalizedEffectStyle,
  NormalizedGridStyle,
  NormalizedPaintStyle,
  NormalizedMode,
  ValidationIssue,
  CanonicalValue,
  RenderConfig,
  ResolvedAliasChain,
} from './types.js';
import {
  canonicalizeColor,
  canonicalizeFloat,
  colorToHex,
  formatFloat,
  isColor,
  toTokenPath,
  normalizationKey,
} from './format.js';
import { classifyToken } from './classify.js';

interface ResolvedValue {
  aliasChain?: ResolvedAliasChain;
  canonical: CanonicalValue | null;
}

const MAX_ALIAS_DEPTH = 25;

function resolveAlias(
  varId: string,
  modeId: string,
  variablesById: Map<string, RawVariable>,
  defaultModeByCollection: Map<string, string>,
  issues: ValidationIssue[],
): ResolvedValue {
  const chain: string[] = [];
  const seen = new Set<string>();
  let currentId: string | undefined = varId;
  let currentModeId = modeId;

  while (currentId) {
    if (chain.length > MAX_ALIAS_DEPTH || seen.has(currentId)) {
      const head: string = chain[0] ?? varId;
      issues.push({
        severity: 'error',
        code: 'alias_cycle_or_too_deep',
        target: head,
        message: `Alias chain for variable ${head} cycles or exceeds depth ${MAX_ALIAS_DEPTH}.`,
      });
      return { aliasChain: { path: chain, brokenAt: currentId }, canonical: null };
    }
    seen.add(currentId);
    chain.push(currentId);
    const v: RawVariable | undefined = variablesById.get(currentId);
    if (!v) {
      issues.push({
        severity: 'error',
        code: 'broken_alias',
        target: chain[0] ?? varId,
        message: `Alias chain references missing variable ${currentId}.`,
      });
      return { aliasChain: { path: chain, brokenAt: currentId }, canonical: null };
    }
    // The aliased variable may not have a value in this mode — fall back to its collection default.
    let modeValue = v.valuesByMode[currentModeId];
    if (!modeValue) {
      const fallback = defaultModeByCollection.get(v.collectionId);
      if (fallback) {
        modeValue = v.valuesByMode[fallback];
        currentModeId = fallback;
      }
    }
    if (!modeValue) {
      issues.push({
        severity: 'warn',
        code: 'no_value_for_mode',
        target: chain[0] ?? varId,
        message: `Variable ${v.name} has no value for mode ${currentModeId} and no default.`,
      });
      return { aliasChain: { path: chain }, canonical: null };
    }
    if (modeValue.type === 'ALIAS') {
      currentId = modeValue.variableId;
      continue;
    }
    const canonical = canonicalizePrimitive(modeValue.value);
    return {
      aliasChain: chain.length > 1 ? { path: chain } : undefined,
      canonical,
    };
  }
  return { canonical: null };
}

function canonicalizePrimitive(v: unknown): CanonicalValue | null {
  if (isColor(v)) return canonicalizeColor(v);
  if (typeof v === 'number') return canonicalizeFloat(v);
  if (typeof v === 'string') return { type: 'STRING', value: v };
  if (typeof v === 'boolean') return { type: 'BOOLEAN', value: v };
  return null;
}

function aliasChainToNames(
  chain: ResolvedAliasChain | undefined,
  pathById: Map<string, string>,
): ResolvedAliasChain | undefined {
  if (!chain) return undefined;
  return {
    path: chain.path.map((id) => pathById.get(id) ?? id),
    brokenAt: chain.brokenAt ? pathById.get(chain.brokenAt) ?? chain.brokenAt : undefined,
  };
}

export function normalize(snapshot: RawSnapshot, cfg: RenderConfig): InternalModel {
  const issues: ValidationIssue[] = [];

  // ----- Modes -----
  const collectionById = new Map(snapshot.variableCollections.map((c) => [c.id, c]));
  const defaultModeByCollection = new Map(
    snapshot.variableCollections.map((c) => [c.id, c.defaultModeId]),
  );

  const modes: NormalizedMode[] = [];
  const seenModeNames = new Set<string>();
  for (const col of snapshot.variableCollections) {
    for (const m of col.modes) {
      modes.push({ id: m.id, name: m.name, collectionId: col.id, collectionName: col.name });
      seenModeNames.add(m.name);
    }
  }
  modes.sort((a, b) =>
    a.collectionName.localeCompare(b.collectionName) || a.name.localeCompare(b.name),
  );

  const defaultCollection = snapshot.variableCollections[0];
  const defaultModeName: string = defaultCollection
    ? defaultCollection.modes.find((m) => m.id === defaultCollection.defaultModeId)?.name ??
      defaultCollection.modes[0]?.name ?? 'Default'
    : 'Default';

  const modeNames = Array.from(seenModeNames).sort();
  const modeNameFilter =
    cfg.modesToInclude && cfg.modesToInclude.length > 0
      ? new Set(cfg.modesToInclude)
      : null;

  // ----- Variables -----
  const visibleVars = snapshot.variables.filter((v) => cfg.includeHidden || !v.hiddenFromPublishing);
  const variablesById = new Map(visibleVars.map((v) => [v.id, v]));
  const pathById = new Map<string, string>();
  for (const v of visibleVars) pathById.set(v.id, toTokenPath(v.name));

  const tokens: NormalizedToken[] = [];

  // Naming-collision detection: two distinct rawNames that normalize to the same key.
  const collisionMap = new Map<string, string[]>();
  for (const v of visibleVars) {
    const key = normalizationKey(v.name);
    const arr = collisionMap.get(key) ?? [];
    arr.push(v.name);
    collisionMap.set(key, arr);
  }
  for (const [, names] of collisionMap) {
    const distinct = Array.from(new Set(names));
    if (distinct.length > 1) {
      issues.push({
        severity: 'warn',
        code: 'naming_collision',
        target: distinct.join(' | '),
        message: `Variables with effectively-equivalent names exist: ${distinct.join(', ')}. The converter will NOT silently normalize — fix in Figma.`,
      });
    }
  }

  for (const v of visibleVars) {
    const collection = collectionById.get(v.collectionId);
    const collectionName = collection?.name ?? '(unknown)';
    const classification = classifyToken(collectionName, v.name, cfg);
    if (classification === 'unclassified') {
      issues.push({
        severity: 'warn',
        code: 'unclassified_token',
        target: v.name,
        message: `Variable "${v.name}" in collection "${collectionName}" did not match any classification pattern.`,
      });
    }
    if (!v.description || v.description.trim().length === 0) {
      issues.push({
        severity: 'info',
        code: 'missing_description',
        target: v.name,
        message: `Variable "${v.name}" has no description.`,
      });
    }

    const byMode: NormalizedToken['byMode'] = {};
    let hasAlias = false;

    const collectionModes = collection?.modes ?? [];
    for (const mode of collectionModes) {
      if (modeNameFilter && !modeNameFilter.has(mode.name)) continue;
      const raw: RawVariableValue | undefined = v.valuesByMode[mode.id];
      if (!raw) {
        issues.push({
          severity: 'warn',
          code: 'no_value_for_mode',
          target: v.name,
          message: `Variable "${v.name}" has no value for mode "${mode.name}".`,
        });
        byMode[mode.name] = { value: null };
        continue;
      }
      if (raw.type === 'ALIAS') {
        hasAlias = true;
        const resolved = resolveAlias(
          v.id,
          mode.id,
          variablesById,
          defaultModeByCollection,
          issues,
        );
        byMode[mode.name] = {
          aliasChain: aliasChainToNames(resolved.aliasChain, pathById),
          value: resolved.canonical,
        };
      } else {
        byMode[mode.name] = { value: canonicalizePrimitive(raw.value) };
      }
    }

    tokens.push({
      id: v.id,
      path: toTokenPath(v.name),
      rawName: v.name,
      collectionName,
      type: v.resolvedType,
      description: v.description,
      scopes: [...v.scopes].sort(),
      codeSyntax: v.codeSyntax,
      classification,
      hasAlias,
      byMode,
    });
  }
  tokens.sort((a, b) => a.path.localeCompare(b.path));

  // ----- Paint styles -----
  const paintStyles: NormalizedPaintStyle[] = snapshot.paintStyles.map((s) => {
    const first = s.paints.find((p) => p.type === 'SOLID' && p.color);
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      hex: first?.color ? colorToHex(first.color) : null,
      alpha: first?.color ? formatFloat(first.color.a) : null,
      boundTokenPath: s.boundVariableId ? pathById.get(s.boundVariableId) ?? null : null,
    };
  });
  paintStyles.sort((a, b) => a.name.localeCompare(b.name));
  for (const s of snapshot.paintStyles) {
    if (!s.boundVariableId) {
      issues.push({
        severity: 'warn',
        code: 'unbound_paint_style',
        target: s.name,
        message: `Paint style "${s.name}" is not bound to a variable (loose hex value).`,
      });
    }
  }

  // ----- Text styles -----
  const textStyles: NormalizedTextStyle[] = snapshot.textStyles
    .map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      fontFamily: s.fontFamily,
      fontWeight: String(s.fontWeight),
      fontSize: formatFloat(s.fontSize),
      lineHeight: formatLineHeight(s.lineHeight),
      letterSpacing: formatLetterSpacing(s.letterSpacing),
      paragraphSpacing: s.paragraphSpacing != null ? formatFloat(s.paragraphSpacing) : null,
      textDecoration: s.textDecoration ?? null,
      textCase: s.textCase ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // ----- Effect styles -----
  const effectStyles: NormalizedEffectStyle[] = snapshot.effectStyles
    .map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      effects: s.effects.map((e) => ({
        type: e.type,
        colorHex: e.color ? colorToHex(e.color) : undefined,
        alpha: e.color ? formatFloat(e.color.a) : undefined,
        offsetX: e.offset ? formatFloat(e.offset.x) : undefined,
        offsetY: e.offset ? formatFloat(e.offset.y) : undefined,
        radius: formatFloat(e.radius),
        spread: e.spread != null ? formatFloat(e.spread) : undefined,
      })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // ----- Grid styles -----
  const gridStyles: NormalizedGridStyle[] = snapshot.gridStyles
    .map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      grids: s.layoutGrids.map((g) => ({
        pattern: g.pattern,
        sectionSize: g.sectionSize != null ? formatFloat(g.sectionSize) : undefined,
        count: g.count,
        gutterSize: g.gutterSize != null ? formatFloat(g.gutterSize) : undefined,
        offset: g.offset != null ? formatFloat(g.offset) : undefined,
        alignment: g.alignment,
      })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // ----- Components -----
  const components: NormalizedComponent[] = snapshot.components
    .map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      documentationLinks: c.documentationLinks,
      setId: c.componentSetId,
      variantValues: c.variantValues,
      codeConnectSrc: c.codeConnectSrc ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const componentSets: NormalizedComponentSet[] = snapshot.componentSets
    .map((cs) => {
      const variantProps = cs.propertyDefinitions
        .filter((p) => p.kind === 'VARIANT')
        .map((p) => ({ name: p.name, options: [...(p.options ?? [])].sort() }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const componentProps = cs.propertyDefinitions
        .filter((p) => p.kind !== 'VARIANT')
        .map((p) => ({
          name: p.name,
          kind: p.kind as Exclude<typeof p.kind, 'VARIANT'>,
          defaultValue: p.defaultValue,
          required: p.required,
          options: p.options ? [...p.options].sort() : undefined,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const setComponents = snapshot.components.filter((c) => c.componentSetId === cs.id);
      const present = setComponents.map((c) => c.variantValues);
      const presentKeys = new Set(present.map(serializeVariantValues));
      const missing: Record<string, string>[] = [];
      if (variantProps.length > 0) {
        const combos = cartesianProduct(variantProps);
        for (const combo of combos) {
          if (!presentKeys.has(serializeVariantValues(combo))) missing.push(combo);
        }
      }
      if (variantProps.length === 0) {
        issues.push({
          severity: 'warn',
          code: 'component_no_variant_props',
          target: cs.name,
          message: `Component set "${cs.name}" has no VARIANT properties.`,
        });
      }
      if (!cs.description || cs.description.trim().length === 0) {
        issues.push({
          severity: 'info',
          code: 'missing_description',
          target: cs.name,
          message: `Component set "${cs.name}" has no description.`,
        });
      }
      return {
        id: cs.id,
        name: cs.name,
        description: cs.description,
        documentationLinks: cs.documentationLinks,
        variantProperties: variantProps,
        componentProperties: componentProps,
        presentCombinations: present,
        missingCombinations: missing,
        codeConnectSrc: cs.codeConnectSrc ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  // Standalone components (not in a set) with no description
  for (const c of snapshot.components) {
    if (c.componentSetId == null && (!c.description || c.description.trim().length === 0)) {
      issues.push({
        severity: 'info',
        code: 'missing_description',
        target: c.name,
        message: `Component "${c.name}" has no description.`,
      });
    }
  }

  // Stable order for the validation report
  issues.sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      a.code.localeCompare(b.code) ||
      a.target.localeCompare(b.target),
  );

  return {
    source: snapshot.source,
    modes,
    defaultModeName,
    modeNames,
    tokens,
    paintStyles,
    textStyles,
    effectStyles,
    gridStyles,
    components,
    componentSets,
    validation: issues,
    stats: {
      tokenCount: tokens.length,
      componentCount: components.length + componentSets.length,
      issueCount: issues.length,
    },
  };
}

function severityRank(s: ValidationIssue['severity']): number {
  return s === 'error' ? 0 : s === 'warn' ? 1 : 2;
}

function serializeVariantValues(v: Record<string, string>): string {
  return Object.keys(v)
    .sort()
    .map((k) => `${k}=${v[k]}`)
    .join('|');
}

function cartesianProduct(
  props: { name: string; options: string[] }[],
): Record<string, string>[] {
  if (props.length === 0) return [];
  let acc: Record<string, string>[] = [{}];
  for (const p of props) {
    const next: Record<string, string>[] = [];
    for (const row of acc) {
      for (const opt of p.options) next.push({ ...row, [p.name]: opt });
    }
    acc = next;
  }
  return acc;
}

function formatLineHeight(lh: { unit: string; value?: number }): string {
  if (lh.unit === 'AUTO') return 'auto';
  if (lh.value == null) return 'auto';
  if (lh.unit === 'PERCENT') return `${formatFloat(lh.value)}%`;
  return `${formatFloat(lh.value)}px`;
}

function formatLetterSpacing(ls: { unit: string; value: number }): string {
  if (ls.unit === 'PERCENT') return `${formatFloat(ls.value)}%`;
  return `${formatFloat(ls.value)}px`;
}
