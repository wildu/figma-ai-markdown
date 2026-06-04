import type {
  RawSnapshot,
  RawVariable,
  RawVariableCollection,
  RawPaintStyle,
  RawTextStyle,
  RawEffectStyle,
  RawGridStyle,
  RawComponent,
  RawComponentSet,
  RawVariableValue,
  RawCodeSyntax,
  FigmaVariableType,
  RawColor,
  ComponentPropertyKind,
} from '../core/types.js';

export interface RestFetchOptions {
  token: string;
  fileKey: string;
  branch?: string | null;
  /** override for testing */
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

const DEFAULT_BASE = 'https://api.figma.com';

export async function fetchFigmaSnapshot(opts: RestFetchOptions): Promise<RawSnapshot> {
  const f = opts.fetchImpl ?? fetch;
  const base = opts.baseUrl ?? DEFAULT_BASE;
  const headers = { 'X-Figma-Token': opts.token };

  const fileMetaUrl = `${base}/v1/files/${opts.fileKey}?depth=1`;
  const fileRes = await f(fileMetaUrl, { headers });
  if (!fileRes.ok) {
    throw new Error(`Figma /v1/files failed: ${fileRes.status} ${fileRes.statusText}`);
  }
  const fileBody = (await fileRes.json()) as { name: string; lastModified: string };

  const { collections, variables } = await fetchVariables(opts, f, base);
  const { paintStyles, textStyles, effectStyles, gridStyles } = await fetchStyles(opts, f, base);
  const { components, componentSets } = await fetchComponentsAndSets(opts, f, base);

  return {
    source: {
      fileKey: opts.fileKey,
      fileName: fileBody.name,
      branch: opts.branch ?? null,
      lastModified: fileBody.lastModified,
    },
    variableCollections: collections,
    variables,
    paintStyles,
    textStyles,
    effectStyles,
    gridStyles,
    components,
    componentSets,
  };
}

// ---------- Variables (Enterprise-only — gracefully degrade on 403) ----------

interface RestVariablesResponse {
  meta?: {
    variableCollections?: Record<
      string,
      {
        id: string;
        name: string;
        modes: { modeId: string; name: string }[];
        defaultModeId: string;
        hiddenFromPublishing?: boolean;
      }
    >;
    variables?: Record<
      string,
      {
        id: string;
        name: string;
        variableCollectionId: string;
        resolvedType: FigmaVariableType;
        description: string;
        scopes: string[];
        codeSyntax?: RawCodeSyntax;
        hiddenFromPublishing?: boolean;
        valuesByMode: Record<string, unknown>;
      }
    >;
  };
}

async function fetchVariables(
  opts: RestFetchOptions,
  f: typeof fetch,
  base: string,
): Promise<{ collections: RawVariableCollection[]; variables: RawVariable[] }> {
  const url = `${base}/v1/files/${opts.fileKey}/variables/local`;
  const res = await f(url, { headers: { 'X-Figma-Token': opts.token } });
  if (res.status === 403) {
    // Enterprise-only endpoint. Fail soft so the rest of the snapshot still builds.
    return { collections: [], variables: [] };
  }
  if (!res.ok) {
    throw new Error(`Figma /variables/local failed: ${res.status} ${res.statusText}`);
  }
  const body = (await res.json()) as RestVariablesResponse;
  const collections: RawVariableCollection[] = Object.values(body.meta?.variableCollections ?? {}).map(
    (c) => ({
      id: c.id,
      name: c.name,
      modes: c.modes.map((m) => ({ id: m.modeId, name: m.name })),
      defaultModeId: c.defaultModeId,
      hiddenFromPublishing: c.hiddenFromPublishing,
    }),
  );
  const variables: RawVariable[] = Object.values(body.meta?.variables ?? {}).map((v) => ({
    id: v.id,
    name: v.name,
    collectionId: v.variableCollectionId,
    resolvedType: v.resolvedType,
    description: v.description ?? '',
    scopes: v.scopes ?? [],
    codeSyntax: v.codeSyntax ?? {},
    hiddenFromPublishing: v.hiddenFromPublishing,
    valuesByMode: convertValuesByMode(v.valuesByMode),
  }));
  return { collections, variables };
}

function convertValuesByMode(input: Record<string, unknown>): Record<string, RawVariableValue> {
  const out: Record<string, RawVariableValue> = {};
  for (const [modeId, value] of Object.entries(input)) {
    if (
      typeof value === 'object' &&
      value !== null &&
      (value as Record<string, unknown>).type === 'VARIABLE_ALIAS'
    ) {
      const v = value as { id: string };
      out[modeId] = { type: 'ALIAS', variableId: v.id };
    } else if (
      typeof value === 'object' &&
      value !== null &&
      'r' in (value as object) &&
      'g' in (value as object)
    ) {
      const c = value as RawColor;
      out[modeId] = {
        type: 'PRIMITIVE',
        value: { r: c.r, g: c.g, b: c.b, a: 'a' in c ? c.a : 1 },
      };
    } else if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
      out[modeId] = { type: 'PRIMITIVE', value };
    }
  }
  return out;
}

// ---------- Styles ----------

interface RestStylesResponse {
  meta?: {
    styles?: {
      node_id: string;
      style_type: 'FILL' | 'TEXT' | 'EFFECT' | 'GRID';
      name: string;
      description: string;
    }[];
  };
}

interface RestNodesResponse {
  nodes: Record<string, { document: unknown } | null>;
}

async function fetchStyles(
  opts: RestFetchOptions,
  f: typeof fetch,
  base: string,
): Promise<{
  paintStyles: RawPaintStyle[];
  textStyles: RawTextStyle[];
  effectStyles: RawEffectStyle[];
  gridStyles: RawGridStyle[];
}> {
  const res = await f(`${base}/v1/files/${opts.fileKey}/styles`, {
    headers: { 'X-Figma-Token': opts.token },
  });
  if (!res.ok) {
    throw new Error(`Figma /styles failed: ${res.status} ${res.statusText}`);
  }
  const body = (await res.json()) as RestStylesResponse;
  const styles = body.meta?.styles ?? [];
  if (styles.length === 0) {
    return { paintStyles: [], textStyles: [], effectStyles: [], gridStyles: [] };
  }

  const nodeIds = styles.map((s) => s.node_id);
  const nodeMap = await fetchNodes(opts, f, base, nodeIds);

  const paintStyles: RawPaintStyle[] = [];
  const textStyles: RawTextStyle[] = [];
  const effectStyles: RawEffectStyle[] = [];
  const gridStyles: RawGridStyle[] = [];

  for (const s of styles) {
    const node = nodeMap[s.node_id];
    if (!node) continue;
    const doc = (node as { document: Record<string, unknown> }).document;
    switch (s.style_type) {
      case 'FILL':
        paintStyles.push({
          id: s.node_id,
          name: s.name,
          description: s.description,
          paints: extractPaints(doc),
          boundVariableId: extractBoundVar(doc, 'fills'),
        });
        break;
      case 'TEXT':
        textStyles.push(extractTextStyle(s.node_id, s.name, s.description, doc));
        break;
      case 'EFFECT':
        effectStyles.push({
          id: s.node_id,
          name: s.name,
          description: s.description,
          effects: extractEffects(doc),
        });
        break;
      case 'GRID':
        gridStyles.push({
          id: s.node_id,
          name: s.name,
          description: s.description,
          layoutGrids: extractGrids(doc),
        });
        break;
    }
  }
  return { paintStyles, textStyles, effectStyles, gridStyles };
}

async function fetchNodes(
  opts: RestFetchOptions,
  f: typeof fetch,
  base: string,
  ids: string[],
): Promise<RestNodesResponse['nodes']> {
  const merged: RestNodesResponse['nodes'] = {};
  // The /nodes endpoint accepts up to ~50 ids per call comfortably.
  const chunkSize = 50;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const url = `${base}/v1/files/${opts.fileKey}/nodes?ids=${encodeURIComponent(chunk.join(','))}`;
    const res = await f(url, { headers: { 'X-Figma-Token': opts.token } });
    if (!res.ok) throw new Error(`Figma /nodes failed: ${res.status} ${res.statusText}`);
    const body = (await res.json()) as RestNodesResponse;
    Object.assign(merged, body.nodes);
  }
  return merged;
}

function extractPaints(doc: Record<string, unknown>): RawPaintStyle['paints'] {
  const fills = Array.isArray(doc.fills) ? (doc.fills as Record<string, unknown>[]) : [];
  return fills.map((p) => ({
    type: String(p.type ?? 'UNKNOWN'),
    color: p.color as RawColor | undefined,
    opacity: typeof p.opacity === 'number' ? p.opacity : undefined,
  }));
}

function extractBoundVar(doc: Record<string, unknown>, key: string): string | undefined {
  const bv = (doc.boundVariables as Record<string, unknown> | undefined) ?? undefined;
  if (!bv) return undefined;
  const entry = bv[key];
  if (Array.isArray(entry) && entry.length > 0 && entry[0]) {
    const e = entry[0] as { id?: string };
    return e.id;
  }
  if (entry && typeof entry === 'object' && 'id' in entry) {
    return (entry as { id: string }).id;
  }
  return undefined;
}

function extractTextStyle(
  id: string,
  name: string,
  description: string,
  doc: Record<string, unknown>,
): RawTextStyle {
  const style = (doc.style as Record<string, unknown> | undefined) ?? {};
  const lhUnit = (style.lineHeightUnit as 'PIXELS' | 'PERCENT' | undefined) ?? 'PIXELS';
  const lhPx = typeof style.lineHeightPx === 'number' ? (style.lineHeightPx as number) : undefined;
  const lhPct = typeof style.lineHeightPercent === 'number' ? (style.lineHeightPercent as number) : undefined;
  const lsUnit = (style.letterSpacingUnit as 'PIXELS' | 'PERCENT' | undefined) ?? 'PIXELS';
  return {
    id,
    name,
    description,
    fontFamily: String(style.fontFamily ?? ''),
    fontWeight: (style.fontWeight as number) ?? 400,
    fontSize: (style.fontSize as number) ?? 0,
    lineHeight:
      lhUnit === 'PERCENT'
        ? { unit: 'PERCENT', value: lhPct }
        : { unit: 'PIXELS', value: lhPx },
    letterSpacing: { unit: lsUnit, value: (style.letterSpacing as number) ?? 0 },
    paragraphSpacing: style.paragraphSpacing as number | undefined,
    textDecoration: style.textDecoration as string | undefined,
    textCase: style.textCase as string | undefined,
  };
}

function extractEffects(doc: Record<string, unknown>): RawEffectStyle['effects'] {
  const effects = Array.isArray(doc.effects) ? (doc.effects as Record<string, unknown>[]) : [];
  return effects.map((e) => ({
    type: e.type as RawEffectStyle['effects'][number]['type'],
    color: e.color as RawColor | undefined,
    offset: e.offset as { x: number; y: number } | undefined,
    radius: (e.radius as number) ?? 0,
    spread: e.spread as number | undefined,
    visible: e.visible as boolean | undefined,
  }));
}

function extractGrids(doc: Record<string, unknown>): RawGridStyle['layoutGrids'] {
  const grids = Array.isArray(doc.layoutGrids)
    ? (doc.layoutGrids as Record<string, unknown>[])
    : [];
  return grids.map((g) => ({
    pattern: g.pattern as RawGridStyle['layoutGrids'][number]['pattern'],
    sectionSize: g.sectionSize as number | undefined,
    count: g.count as number | undefined,
    gutterSize: g.gutterSize as number | undefined,
    offset: g.offset as number | undefined,
    alignment: g.alignment as string | undefined,
  }));
}

// ---------- Components ----------

interface RestComponentsResponse {
  meta?: {
    components?: {
      node_id: string;
      name: string;
      description: string;
      component_set_id?: string | null;
      documentation_links?: { uri: string }[];
    }[];
  };
}

interface RestComponentSetsResponse {
  meta?: {
    component_sets?: {
      node_id: string;
      name: string;
      description: string;
      documentation_links?: { uri: string }[];
    }[];
  };
}

async function fetchComponentsAndSets(
  opts: RestFetchOptions,
  f: typeof fetch,
  base: string,
): Promise<{ components: RawComponent[]; componentSets: RawComponentSet[] }> {
  const headers = { 'X-Figma-Token': opts.token };
  const [compRes, setRes] = await Promise.all([
    f(`${base}/v1/files/${opts.fileKey}/components`, { headers }),
    f(`${base}/v1/files/${opts.fileKey}/component_sets`, { headers }),
  ]);
  if (!compRes.ok) throw new Error(`Figma /components failed: ${compRes.status}`);
  if (!setRes.ok) throw new Error(`Figma /component_sets failed: ${setRes.status}`);
  const compBody = (await compRes.json()) as RestComponentsResponse;
  const setBody = (await setRes.json()) as RestComponentSetsResponse;

  const setMetas = setBody.meta?.component_sets ?? [];
  const compMetas = compBody.meta?.components ?? [];

  // Pull componentPropertyDefinitions and variant values from the node detail.
  const setIds = setMetas.map((s) => s.node_id);
  const compIds = compMetas.map((c) => c.node_id);
  const nodeIds = [...setIds, ...compIds];
  const nodeMap = nodeIds.length > 0 ? await fetchNodes(opts, f, base, nodeIds) : {};

  const componentSets: RawComponentSet[] = setMetas.map((s) => {
    const node = nodeMap[s.node_id];
    const doc = (node as { document: Record<string, unknown> } | null | undefined)?.document ?? {};
    return {
      id: s.node_id,
      name: s.name,
      description: s.description,
      documentationLinks: (s.documentation_links ?? []).map((l) => l.uri),
      propertyDefinitions: extractPropertyDefs(doc),
    };
  });

  const components: RawComponent[] = compMetas.map((c) => {
    const node = nodeMap[c.node_id];
    const doc = (node as { document: Record<string, unknown> } | null | undefined)?.document ?? {};
    return {
      id: c.node_id,
      name: c.name,
      description: c.description,
      documentationLinks: (c.documentation_links ?? []).map((l) => l.uri),
      componentSetId: c.component_set_id ?? null,
      variantValues: parseVariantValuesFromName(c.name),
    };
  });

  return { components, componentSets };
}

function extractPropertyDefs(doc: Record<string, unknown>): RawComponentSet['propertyDefinitions'] {
  const defs = doc.componentPropertyDefinitions;
  if (!defs || typeof defs !== 'object') return [];
  const out: RawComponentSet['propertyDefinitions'] = [];
  for (const [rawName, raw] of Object.entries(defs as Record<string, unknown>)) {
    const def = raw as {
      type: ComponentPropertyKind;
      defaultValue?: string | boolean;
      variantOptions?: string[];
      preferredValues?: { type: string; key: string }[];
    };
    const cleanName = rawName.split('#')[0]!;
    out.push({
      name: cleanName,
      kind: def.type,
      defaultValue: def.defaultValue,
      options:
        def.type === 'VARIANT'
          ? def.variantOptions ?? []
          : def.preferredValues?.map((p) => p.key) ?? undefined,
    });
  }
  return out;
}

/**
 * Variant components are named like "Property1=Value1, Property2=Value2".
 */
function parseVariantValuesFromName(name: string): Record<string, string> {
  if (!name.includes('=')) return {};
  const out: Record<string, string> = {};
  const parts = name.split(',').map((p) => p.trim());
  for (const p of parts) {
    const idx = p.indexOf('=');
    if (idx === -1) continue;
    out[p.slice(0, idx).trim()] = p.slice(idx + 1).trim();
  }
  return out;
}
