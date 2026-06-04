/// <reference types="@figma/plugin-typings" />

import {
  ViewSpec,
  ViewNode,
  FrameNodeSpec,
  TextNodeSpec,
  RectNodeSpec,
  ComponentRefSpec,
} from './import-spec.js';
import { LiveIndex } from './import-validate.js';

export interface BuildResult {
  pageId: string;
  pageName: string;
  rootNodeId: string;
}

/** Build a ViewSpec into a new page in the current file. */
export async function buildView(spec: ViewSpec, index: LiveIndex): Promise<BuildResult> {
  const page = figma.createPage();
  page.name = spec.name;
  await figma.setCurrentPageAsync(page);

  const rootNode = await buildNode(spec.root, index);
  if (rootNode) page.appendChild(rootNode);

  // Center viewport on the new content
  if (rootNode) figma.viewport.scrollAndZoomIntoView([rootNode]);

  return { pageId: page.id, pageName: page.name, rootNodeId: rootNode?.id ?? page.id };
}

async function buildNode(spec: ViewNode, index: LiveIndex): Promise<SceneNode | null> {
  switch (spec.type) {
    case 'frame':
      return await buildFrame(spec, index);
    case 'text':
      return await buildText(spec, index);
    case 'rect':
      return buildRect(spec, index);
    case 'component':
      return buildComponent(spec, index);
  }
}

// ---------- Frame ----------

async function buildFrame(spec: FrameNodeSpec, index: LiveIndex): Promise<FrameNode> {
  const frame = figma.createFrame();
  if (spec.name) frame.name = spec.name;

  if (spec.layout && spec.layout !== 'none') {
    frame.layoutMode = spec.layout === 'vertical' ? 'VERTICAL' : 'HORIZONTAL';
    if (spec.gap != null) frame.itemSpacing = spec.gap;
    applyPadding(frame, spec.padding);
    if (spec.align) frame.counterAxisAlignItems = alignToFigma(spec.align);
    if (spec.justify) frame.primaryAxisAlignItems = justifyToFigma(spec.justify);
  }

  applyFill(frame, spec.fill, index);
  applyStroke(frame, spec.stroke, spec.strokeWidth, index);
  if (spec.cornerRadius != null) frame.cornerRadius = spec.cornerRadius;

  // Build children, append, then size them — FILL requires an auto-layout parent.
  if (spec.children) {
    for (const c of spec.children) {
      const child = await buildNode(c, index);
      if (!child) continue;
      frame.appendChild(child);
      applyChildSize(child, c, frame);
    }
  }

  applySelfSize(frame, spec.width, spec.height);
  return frame;
}

/** Apply size to a node that has just been appended to `parent`. */
function applyChildSize(node: SceneNode, spec: ViewNode, parent: FrameNode): void {
  if (spec.type !== 'frame') return;
  const w = spec.width;
  const h = spec.height;
  const parentIsAutoLayout = parent.layoutMode !== 'NONE';
  try {
    if (typeof w === 'number') (node as FrameNode).resize(w, (node as FrameNode).height);
    else if (w === 'fill' && parentIsAutoLayout) (node as FrameNode).layoutSizingHorizontal = 'FILL';
    else if ((w === 'hug' || w == null) && spec.layout && spec.layout !== 'none')
      (node as FrameNode).layoutSizingHorizontal = 'HUG';

    if (typeof h === 'number') (node as FrameNode).resize((node as FrameNode).width, h);
    else if (h === 'fill' && parentIsAutoLayout) (node as FrameNode).layoutSizingVertical = 'FILL';
    else if ((h === 'hug' || h == null) && spec.layout && spec.layout !== 'none')
      (node as FrameNode).layoutSizingVertical = 'HUG';
  } catch {
    /* swallow — sizing is best-effort */
  }
}

/** Apply size to a node that has NO parent (yet) — used for the root frame. */
function applySelfSize(
  frame: FrameNode,
  w: FrameNodeSpec['width'],
  h: FrameNodeSpec['height'],
): void {
  try {
    if (typeof w === 'number') frame.resize(w, frame.height);
    // FILL is impossible without an auto-layout parent — silently skip.
    if (typeof h === 'number') frame.resize(frame.width, h);
  } catch {
    /* ignore */
  }
}

function applyPadding(frame: FrameNode, p: FrameNodeSpec['padding']): void {
  if (p == null) return;
  if (typeof p === 'number') {
    frame.paddingTop = frame.paddingRight = frame.paddingBottom = frame.paddingLeft = p;
  } else {
    if (p.top != null) frame.paddingTop = p.top;
    if (p.right != null) frame.paddingRight = p.right;
    if (p.bottom != null) frame.paddingBottom = p.bottom;
    if (p.left != null) frame.paddingLeft = p.left;
  }
}

function alignToFigma(a: NonNullable<FrameNodeSpec['align']>): 'MIN' | 'CENTER' | 'MAX' | 'BASELINE' {
  return a === 'center' ? 'CENTER' : a === 'end' ? 'MAX' : 'MIN';
}

function justifyToFigma(
  j: NonNullable<FrameNodeSpec['justify']>,
): 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN' {
  return j === 'center'
    ? 'CENTER'
    : j === 'end'
      ? 'MAX'
      : j === 'space-between'
        ? 'SPACE_BETWEEN'
        : 'MIN';
}

// ---------- Text ----------

async function buildText(spec: TextNodeSpec, index: LiveIndex): Promise<TextNode> {
  const text = figma.createText();
  if (spec.name) text.name = spec.name;

  // Load font before setting text — Figma requires this.
  const style = spec.style ? index.textStylesByName.get(spec.style) : undefined;
  if (style) {
    await figma.loadFontAsync(style.fontName);
    text.characters = spec.value;
    await text.setTextStyleIdAsync(style.id);
  } else {
    const fallback: FontName = { family: 'Inter', style: 'Regular' };
    try {
      await figma.loadFontAsync(fallback);
      text.fontName = fallback;
    } catch {
      // Inter may not be available; try the text node's default.
      await figma.loadFontAsync(text.fontName as FontName);
    }
    text.characters = spec.value;
  }

  applyFill(text, spec.fill, index);
  return text;
}

// ---------- Rect ----------

function buildRect(spec: RectNodeSpec, index: LiveIndex): RectangleNode {
  const rect = figma.createRectangle();
  if (spec.name) rect.name = spec.name;
  rect.resize(spec.width, spec.height);
  if (spec.cornerRadius != null) rect.cornerRadius = spec.cornerRadius;
  applyFill(rect, spec.fill, index);
  return rect;
}

// ---------- Component instance ----------

function buildComponent(spec: ComponentRefSpec, index: LiveIndex): SceneNode | null {
  const set = index.componentSetsByName.get(spec.name);
  const standalone = index.componentsByName.get(spec.name);

  let source: ComponentNode | null = null;
  if (set && spec.variants) {
    const children = set.children.filter((c) => c.type === 'COMPONENT') as ComponentNode[];
    source = children.find((c) => matchesVariants(c.variantProperties ?? {}, spec.variants!)) ?? null;
  } else if (set) {
    source = (set.defaultVariant as ComponentNode | null) ??
      (set.children.find((c) => c.type === 'COMPONENT') as ComponentNode | undefined) ?? null;
  } else if (standalone) {
    source = standalone;
  }

  if (!source) return null;
  const instance = source.createInstance();

  // Apply non-variant props
  if (spec.props && Object.keys(spec.props).length > 0) {
    try {
      const def = source.componentPropertyDefinitions;
      const update: Record<string, string | boolean> = {};
      for (const [k, v] of Object.entries(spec.props)) {
        // Component prop keys in Figma include a hash suffix (e.g. "label#1:2").
        const matched = Object.keys(def).find((dk) => dk.split('#')[0] === k);
        if (matched) update[matched] = v;
      }
      if (Object.keys(update).length > 0) instance.setProperties(update);
    } catch {
      // Best-effort: silently skip invalid props.
    }
  }

  return instance;
}

function matchesVariants(actual: Record<string, string>, wanted: Record<string, string>): boolean {
  for (const k of Object.keys(wanted)) {
    if (actual[k] !== wanted[k]) return false;
  }
  return true;
}

// ---------- Shared: fill/stroke ----------

function applyFill(node: GeometryMixin & SceneNode, fill: string | undefined, index: LiveIndex): void {
  if (!fill) return;
  if (fill.startsWith('#')) {
    const c = hexToRgba(fill);
    if (!c) return;
    node.fills = [{ type: 'SOLID', color: { r: c.r, g: c.g, b: c.b }, opacity: c.a }];
    return;
  }
  const variable = index.tokensByPath.get(fill.toLowerCase());
  if (!variable) return;
  const paint: SolidPaint = { type: 'SOLID', color: { r: 0, g: 0, b: 0 } };
  const bound = figma.variables.setBoundVariableForPaint(paint, 'color', variable);
  node.fills = [bound];
}

function applyStroke(
  node: GeometryMixin & SceneNode,
  stroke: string | undefined,
  width: number | undefined,
  index: LiveIndex,
): void {
  if (!stroke) return;
  if (stroke.startsWith('#')) {
    const c = hexToRgba(stroke);
    if (!c) return;
    node.strokes = [{ type: 'SOLID', color: { r: c.r, g: c.g, b: c.b }, opacity: c.a }];
  } else {
    const variable = index.tokensByPath.get(stroke.toLowerCase());
    if (variable) {
      const paint: SolidPaint = { type: 'SOLID', color: { r: 0, g: 0, b: 0 } };
      node.strokes = [figma.variables.setBoundVariableForPaint(paint, 'color', variable)];
    }
  }
  if (width != null && 'strokeWeight' in node) {
    (node as { strokeWeight: number }).strokeWeight = width;
  }
}

function hexToRgba(hex: string): { r: number; g: number; b: number; a: number } | null {
  const m = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return {
    r: ((n >> 16) & 0xff) / 255,
    g: ((n >> 8) & 0xff) / 255,
    b: (n & 0xff) / 255,
    a: m[2] ? parseInt(m[2], 16) / 255 : 1,
  };
}
