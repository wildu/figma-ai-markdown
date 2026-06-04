/// <reference types="@figma/plugin-typings" />

// The plugin runs in Figma's sandbox. It cannot use `fetch` directly — that
// happens in the UI iframe (ui.html). This file gathers everything from the
// Figma document, builds a RawSnapshot mirroring the REST shape, and posts
// it to the UI for upload.

import { parseSpec, validateSpec, buildLiveIndex } from './import-validate.js';
import { buildView } from './import-build.js';
import type { ValidationReport } from './import-spec.js';

type PluginMessage =
  | { type: 'export'; url: string; secret: string }
  | { type: 'validate-import'; json: string }
  | { type: 'apply-import'; json: string }
  | { type: 'convert-apply'; viewSpec: unknown }
  | { type: 'save-settings'; url?: string; secret?: string; request?: string };

interface UIMessage {
  type: 'progress' | 'snapshot' | 'error' | 'validation' | 'import-done';
  message?: string;
  snapshot?: unknown;
  url?: string;
  secret?: string;
  report?: ValidationReport;
  pageName?: string;
}

const VARIANT_PROP_SEPARATOR = '#';

figma.showUI(__html__, { width: 420, height: 640 });

// Send view-spec doc + previously-saved settings to the UI on startup.
(async () => {
  const [url, secret, request] = await Promise.all([
    figma.clientStorage.getAsync('fmc.url'),
    figma.clientStorage.getAsync('fmc.secret'),
    figma.clientStorage.getAsync('fmc.request'),
  ]);
  figma.ui.postMessage({
    type: 'init',
    settings: {
      url: typeof url === 'string' ? url : '',
      secret: typeof secret === 'string' ? secret : '',
      request: typeof request === 'string' ? request : '',
    },
  });
})();

figma.ui.onmessage = async (msg: PluginMessage) => {
  try {
    if (msg.type === 'save-settings') {
      if (msg.url !== undefined) await figma.clientStorage.setAsync('fmc.url', msg.url);
      if (msg.secret !== undefined) await figma.clientStorage.setAsync('fmc.secret', msg.secret);
      if (msg.request !== undefined) await figma.clientStorage.setAsync('fmc.request', msg.request);
      return;
    }
    if (msg.type === 'export') {
      post({ type: 'progress', message: 'Loading variables…' });
      const snapshot = await buildSnapshot();
      post({ type: 'snapshot', snapshot, url: msg.url, secret: msg.secret });
      return;
    }
    if (msg.type === 'validate-import') {
      const parsed = parseSpec(msg.json);
      if (!parsed.ok) {
        post({ type: 'error', message: parsed.error });
        return;
      }
      post({ type: 'progress', message: 'Indexing tokens & components…' });
      const index = await buildLiveIndex();
      const report = validateSpec(parsed.spec, index);
      post({ type: 'validation', report });
      return;
    }
    if (msg.type === 'convert-apply') {
      // Validate against the live file (catch LLM hallucinations), then apply.
      const spec = msg.viewSpec as Parameters<typeof buildView>[0];
      if (!spec || typeof spec !== 'object') {
        post({ type: 'error', message: 'Backend returned no spec.' });
        return;
      }
      post({ type: 'progress', message: 'Indexing tokens & components…' });
      const index = await buildLiveIndex();
      const report = validateSpec(spec, index);
      post({ type: 'validation', report });
      if (!report.ok) return; // user sees errors; stop here
      post({ type: 'progress', message: 'Building nodes…' });
      const result = await buildView(spec, index);
      post({ type: 'import-done', pageName: result.pageName });
      figma.notify(`Added "${result.pageName}" to Figma`);
      return;
    }
    if (msg.type === 'apply-import') {
      const parsed = parseSpec(msg.json);
      if (!parsed.ok) {
        post({ type: 'error', message: parsed.error });
        return;
      }
      post({ type: 'progress', message: 'Building nodes…' });
      const index = await buildLiveIndex();
      const result = await buildView(parsed.spec, index);
      post({ type: 'import-done', pageName: result.pageName });
      figma.notify(`Imported view "${result.pageName}"`);
      return;
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

function post(m: UIMessage): void {
  figma.ui.postMessage(m);
}

async function buildSnapshot(): Promise<unknown> {
  const fileKey = figma.fileKey ?? 'local-file';
  const fileName = figma.root.name;

  post({ type: 'progress', message: 'Reading variables…' });
  const { collections, variables } = await readVariables();

  post({ type: 'progress', message: 'Reading styles…' });
  const styles = await readStyles();

  post({ type: 'progress', message: 'Reading components…' });
  const { components, componentSets } = await readComponents();

  return {
    source: {
      fileKey,
      fileName,
      branch: null,
      lastModified: new Date().toISOString(),
    },
    variableCollections: collections,
    variables,
    paintStyles: styles.paintStyles,
    textStyles: styles.textStyles,
    effectStyles: styles.effectStyles,
    gridStyles: styles.gridStyles,
    components,
    componentSets,
  };
}

// -------------------- Variables --------------------

async function readVariables(): Promise<{ collections: unknown[]; variables: unknown[] }> {
  const cols = await figma.variables.getLocalVariableCollectionsAsync();
  const collections = cols.map((c) => ({
    id: c.id,
    name: c.name,
    modes: c.modes.map((m) => ({ id: m.modeId, name: m.name })),
    defaultModeId: c.defaultModeId,
    hiddenFromPublishing: c.hiddenFromPublishing,
  }));

  const vars = await figma.variables.getLocalVariablesAsync();
  const variables = vars.map((v) => ({
    id: v.id,
    name: v.name,
    collectionId: v.variableCollectionId,
    resolvedType: v.resolvedType,
    description: v.description ?? '',
    scopes: v.scopes,
    codeSyntax: normalizeCodeSyntax(v.codeSyntax),
    hiddenFromPublishing: v.hiddenFromPublishing,
    valuesByMode: serializeValuesByMode(v.valuesByMode),
  }));

  return { collections, variables };
}

function normalizeCodeSyntax(cs: { WEB?: string; iOS?: string; ANDROID?: string }): Record<string, string> {
  const out: Record<string, string> = {};
  if (cs.WEB) out.WEB = cs.WEB;
  if (cs.iOS) out.iOS = cs.iOS;
  if (cs.ANDROID) out.ANDROID = cs.ANDROID;
  return out;
}

function serializeValuesByMode(input: { [modeId: string]: VariableValue }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const modeId in input) {
    const v = input[modeId];
    if (
      typeof v === 'object' &&
      v !== null &&
      'type' in v &&
      (v as { type: string }).type === 'VARIABLE_ALIAS'
    ) {
      out[modeId] = { type: 'ALIAS', variableId: (v as { id: string }).id };
    } else if (typeof v === 'object' && v !== null && 'r' in v) {
      const c = v as RGB | RGBA;
      out[modeId] = { type: 'PRIMITIVE', value: { r: c.r, g: c.g, b: c.b, a: 'a' in c ? c.a : 1 } };
    } else {
      out[modeId] = { type: 'PRIMITIVE', value: v };
    }
  }
  return out;
}

// -------------------- Styles --------------------

async function readStyles(): Promise<{
  paintStyles: unknown[];
  textStyles: unknown[];
  effectStyles: unknown[];
  gridStyles: unknown[];
}> {
  const [paints, texts, effects, grids] = await Promise.all([
    figma.getLocalPaintStylesAsync(),
    figma.getLocalTextStylesAsync(),
    figma.getLocalEffectStylesAsync(),
    figma.getLocalGridStylesAsync(),
  ]);

  const paintStyles = paints.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description ?? '',
    paints: p.paints.map(serializePaint),
    boundVariableId: extractBoundVar(
      (p.boundVariables as Record<string, VariableAlias | undefined> | undefined)?.color,
    ),
  }));

  const textStyles = texts.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description ?? '',
    fontFamily: t.fontName.family,
    fontWeight: t.fontName.style,
    fontSize: t.fontSize,
    lineHeight:
      t.lineHeight.unit === 'AUTO'
        ? { unit: 'AUTO' }
        : { unit: t.lineHeight.unit, value: t.lineHeight.value },
    letterSpacing: { unit: t.letterSpacing.unit, value: t.letterSpacing.value },
    paragraphSpacing: t.paragraphSpacing,
    textDecoration: t.textDecoration,
    textCase: t.textCase,
  }));

  const effectStyles = effects.map((e) => ({
    id: e.id,
    name: e.name,
    description: e.description ?? '',
    effects: e.effects.map(serializeEffect),
  }));

  const gridStyles = grids.map((g) => ({
    id: g.id,
    name: g.name,
    description: g.description ?? '',
    layoutGrids: g.layoutGrids.map((lg) => ({
      pattern: lg.pattern,
      sectionSize: 'sectionSize' in lg ? lg.sectionSize : undefined,
      count: 'count' in lg ? lg.count : undefined,
      gutterSize: 'gutterSize' in lg ? lg.gutterSize : undefined,
      offset: 'offset' in lg ? lg.offset : undefined,
      alignment: 'alignment' in lg ? lg.alignment : undefined,
    })),
  }));

  return { paintStyles, textStyles, effectStyles, gridStyles };
}

function serializePaint(p: Paint): unknown {
  if (p.type === 'SOLID') {
    return {
      type: p.type,
      color: { r: p.color.r, g: p.color.g, b: p.color.b, a: p.opacity ?? 1 },
      opacity: p.opacity ?? 1,
    };
  }
  return { type: p.type };
}

function serializeEffect(e: Effect): unknown {
  const base = { type: e.type, radius: 'radius' in e ? e.radius : 0, visible: e.visible };
  if (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW') {
    return {
      ...base,
      color: { r: e.color.r, g: e.color.g, b: e.color.b, a: e.color.a },
      offset: { x: e.offset.x, y: e.offset.y },
      spread: 'spread' in e ? e.spread : undefined,
    };
  }
  return base;
}

function extractBoundVar(b: VariableAlias | undefined): string | undefined {
  return b?.id;
}

// -------------------- Components --------------------

async function readComponents(): Promise<{ components: unknown[]; componentSets: unknown[] }> {
  // Load all pages so findAllWithCriteria can see the full tree (required when
  // `documentAccess: dynamic-page` is set in the manifest).
  await figma.loadAllPagesAsync();

  const sets = figma.root.findAllWithCriteria({ types: ['COMPONENT_SET'] });
  const comps = figma.root.findAllWithCriteria({ types: ['COMPONENT'] });

  const componentSets = sets.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description ?? '',
    documentationLinks: (s.documentationLinks ?? []).map((d) => d.uri),
    propertyDefinitions: serializePropertyDefinitions(s.componentPropertyDefinitions),
  }));

  const components = comps.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? '',
    documentationLinks: (c.documentationLinks ?? []).map((d) => d.uri),
    componentSetId: c.parent && c.parent.type === 'COMPONENT_SET' ? c.parent.id : null,
    variantValues: c.variantProperties ?? {},
  }));

  return { components, componentSets };
}

function serializePropertyDefinitions(
  defs: { [name: string]: ComponentPropertyDefinitions[string] },
): unknown[] {
  const out: unknown[] = [];
  for (const rawName in defs) {
    const d = defs[rawName];
    const cleanName = rawName.split(VARIANT_PROP_SEPARATOR)[0]!;
    out.push({
      name: cleanName,
      kind: d.type,
      defaultValue: d.defaultValue,
      options:
        d.type === 'VARIANT'
          ? d.variantOptions
          : d.preferredValues
            ? d.preferredValues.map((p) => p.key)
            : undefined,
    });
  }
  return out;
}
