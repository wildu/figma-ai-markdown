// ---------------------------------------------------------------------------
// ViewSpec — the JSON DSL the AI emits and the plugin imports.
// Designed to be (a) trivially producible by an LLM, (b) deterministically
// validatable against the live Figma file, (c) lossless enough to round-trip
// auto-layout designs.
// ---------------------------------------------------------------------------

export interface ViewSpec {
  /** Page name in Figma. Required. */
  name: string;
  /** Optional canvas frame size; defaults to hug-contents. */
  width?: number;
  height?: number;
  root: ViewNode;
}

export type ViewNode =
  | FrameNodeSpec
  | TextNodeSpec
  | RectNodeSpec
  | ComponentRefSpec;

export interface FrameNodeSpec {
  type: 'frame';
  name?: string;
  /** Auto-layout direction. `none` = absolute positioning. */
  layout?: 'vertical' | 'horizontal' | 'none';
  gap?: number;
  padding?:
    | number
    | { top?: number; right?: number; bottom?: number; left?: number };
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end' | 'space-between';
  /** Token path (`color.semantic.surface.primary`) or hex (`#ffffff`). */
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  /** Number = fixed, "fill" = fill parent, "hug" = hug contents. */
  width?: number | 'fill' | 'hug';
  height?: number | 'fill' | 'hug';
  children?: ViewNode[];
}

export interface TextNodeSpec {
  type: 'text';
  name?: string;
  /** Literal text content. */
  value: string;
  /** Text style name as it appears in Figma (e.g. "Heading/Large"). */
  style?: string;
  /** Token path or hex for text color. */
  fill?: string;
}

export interface RectNodeSpec {
  type: 'rect';
  name?: string;
  width: number;
  height: number;
  fill?: string;
  cornerRadius?: number;
}

export interface ComponentRefSpec {
  type: 'component';
  /** Component set name OR standalone component name. */
  name: string;
  /** For variant components: `{size:"md", state:"default"}`. */
  variants?: Record<string, string>;
  /** Component property values: `{label:"Save", disabled:false}`. */
  props?: Record<string, string | boolean>;
}

// ---------------------------------------------------------------------------
// Validation report — produced before any node is touched.
// ---------------------------------------------------------------------------

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  severity: IssueSeverity;
  path: string; // dot-path into the spec, e.g. "root.children[2].fill"
  message: string;
}

export interface ValidationReport {
  ok: boolean; // false if any errors
  issues: ValidationIssue[];
  summary: {
    frames: number;
    texts: number;
    rects: number;
    components: number;
    unresolvedTokens: number;
    unresolvedComponents: number;
  };
}
