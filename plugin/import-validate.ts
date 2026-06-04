/// <reference types="@figma/plugin-typings" />

import {
  ViewSpec,
  ViewNode,
  ValidationReport,
  ValidationIssue,
  FrameNodeSpec,
  TextNodeSpec,
  RectNodeSpec,
  ComponentRefSpec,
} from './import-spec.js';

export interface LiveIndex {
  /** Map: token path (color.semantic.surface.primary) → Variable */
  tokensByPath: Map<string, Variable>;
  /** Map: text style name → TextStyle */
  textStylesByName: Map<string, TextStyle>;
  /** Map: component set name → ComponentSetNode */
  componentSetsByName: Map<string, ComponentSetNode>;
  /** Map: standalone component name → ComponentNode */
  componentsByName: Map<string, ComponentNode>;
}

export async function buildLiveIndex(): Promise<LiveIndex> {
  await figma.loadAllPagesAsync();
  const vars = await figma.variables.getLocalVariablesAsync();
  const textStyles = await figma.getLocalTextStylesAsync();
  const sets = figma.root.findAllWithCriteria({ types: ['COMPONENT_SET'] });
  const comps = figma.root.findAllWithCriteria({ types: ['COMPONENT'] });

  return {
    tokensByPath: new Map(vars.map((v) => [toTokenPath(v.name), v])),
    textStylesByName: new Map(textStyles.map((s) => [s.name, s])),
    componentSetsByName: new Map(sets.map((s) => [s.name, s as ComponentSetNode])),
    componentsByName: new Map(
      // Only standalone components (not inside a set)
      comps
        .filter((c) => !c.parent || c.parent.type !== 'COMPONENT_SET')
        .map((c) => [c.name, c as ComponentNode]),
    ),
  };
}

/** Mirrors src/core/format.ts:toTokenPath — keep these in sync. */
export function toTokenPath(rawName: string): string {
  return rawName
    .replace(/\//g, '.')
    .replace(/\s+/g, '-')
    .toLowerCase();
}

export function parseSpec(json: string): { ok: true; spec: ViewSpec } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    return { ok: false, error: 'Invalid JSON: ' + (e instanceof Error ? e.message : String(e)) };
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, error: 'Spec must be an object' };
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    return { ok: false, error: 'Spec.name is required' };
  }
  if (typeof obj.root !== 'object' || obj.root === null) {
    return { ok: false, error: 'Spec.root is required' };
  }
  return { ok: true, spec: parsed as ViewSpec };
}

export function validateSpec(spec: ViewSpec, index: LiveIndex): ValidationReport {
  const issues: ValidationIssue[] = [];
  const counts = {
    frames: 0,
    texts: 0,
    rects: 0,
    components: 0,
    unresolvedTokens: 0,
    unresolvedComponents: 0,
  };
  walk(spec.root, 'root', issues, counts, index);
  const ok = !issues.some((i) => i.severity === 'error');
  return { ok, issues, summary: counts };
}

function walk(
  node: ViewNode,
  path: string,
  issues: ValidationIssue[],
  counts: ValidationReport['summary'],
  index: LiveIndex,
): void {
  if (!node || typeof node !== 'object' || typeof (node as { type: string }).type !== 'string') {
    issues.push({ severity: 'error', path, message: 'Node is missing a `type` field' });
    return;
  }
  switch (node.type) {
    case 'frame':
      counts.frames++;
      validateFrame(node, path, issues, counts, index);
      break;
    case 'text':
      counts.texts++;
      validateText(node, path, issues, counts, index);
      break;
    case 'rect':
      counts.rects++;
      validateRect(node, path, issues, counts, index);
      break;
    case 'component':
      counts.components++;
      validateComponent(node, path, issues, counts, index);
      break;
    default:
      issues.push({
        severity: 'error',
        path,
        message: `Unknown node type "${(node as { type: string }).type}"`,
      });
  }
}

function validateFrame(
  n: FrameNodeSpec,
  path: string,
  issues: ValidationIssue[],
  counts: ValidationReport['summary'],
  index: LiveIndex,
): void {
  validateFill(n.fill, `${path}.fill`, issues, counts, index);
  validateFill(n.stroke, `${path}.stroke`, issues, counts, index);
  if (n.children) {
    n.children.forEach((c, i) => walk(c, `${path}.children[${i}]`, issues, counts, index));
  }
}

function validateText(
  n: TextNodeSpec,
  path: string,
  issues: ValidationIssue[],
  counts: ValidationReport['summary'],
  index: LiveIndex,
): void {
  if (typeof n.value !== 'string') {
    issues.push({ severity: 'error', path: `${path}.value`, message: 'Text node missing `value`' });
  }
  if (n.style && !index.textStylesByName.has(n.style)) {
    issues.push({
      severity: 'warning',
      path: `${path}.style`,
      message: `Text style "${n.style}" not found — will use default text style.`,
    });
  }
  validateFill(n.fill, `${path}.fill`, issues, counts, index);
}

function validateRect(
  n: RectNodeSpec,
  path: string,
  issues: ValidationIssue[],
  counts: ValidationReport['summary'],
  index: LiveIndex,
): void {
  if (typeof n.width !== 'number' || typeof n.height !== 'number') {
    issues.push({ severity: 'error', path, message: 'Rect requires numeric width and height' });
  }
  validateFill(n.fill, `${path}.fill`, issues, counts, index);
}

function validateComponent(
  n: ComponentRefSpec,
  path: string,
  issues: ValidationIssue[],
  counts: ValidationReport['summary'],
  index: LiveIndex,
): void {
  const set = index.componentSetsByName.get(n.name);
  const standalone = index.componentsByName.get(n.name);
  if (!set && !standalone) {
    counts.unresolvedComponents++;
    issues.push({
      severity: 'error',
      path: `${path}.name`,
      message: `Component "${n.name}" not found in this Figma file.`,
    });
    return;
  }
  if (set && n.variants) {
    // Check variant combination exists.
    const children = set.children.filter((c) => c.type === 'COMPONENT') as ComponentNode[];
    const match = children.find((c) => matchesVariants(c.variantProperties ?? {}, n.variants!));
    if (!match) {
      issues.push({
        severity: 'error',
        path: `${path}.variants`,
        message: `No variant of "${n.name}" matches ${JSON.stringify(n.variants)}.`,
      });
    }
  }
}

function matchesVariants(actual: Record<string, string>, wanted: Record<string, string>): boolean {
  for (const k of Object.keys(wanted)) {
    if (actual[k] !== wanted[k]) return false;
  }
  return true;
}

function validateFill(
  fill: string | undefined,
  path: string,
  issues: ValidationIssue[],
  counts: ValidationReport['summary'],
  index: LiveIndex,
): void {
  if (!fill) return;
  if (fill.startsWith('#')) {
    if (!/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(fill)) {
      issues.push({ severity: 'error', path, message: `Invalid hex color "${fill}"` });
    }
    return;
  }
  if (!index.tokensByPath.has(fill.toLowerCase())) {
    counts.unresolvedTokens++;
    issues.push({
      severity: 'warning',
      path,
      message: `Token "${fill}" not found — will skip fill.`,
    });
  }
}
