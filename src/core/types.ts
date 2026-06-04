// ---------------------------------------------------------------------------
// RawSnapshot — the internal contract both ingesters (plugin + REST) produce.
// Spec §10.7 AC-27: plugin-sourced payloads produce identical normalized
// output to REST-sourced payloads — that promise lives here.
// ---------------------------------------------------------------------------

export type FigmaVariableType = 'COLOR' | 'FLOAT' | 'STRING' | 'BOOLEAN';

export interface RawSource {
  fileKey: string;
  fileName: string;
  branch: string | null;
  lastModified: string;
}

export interface RawVariableCollection {
  id: string;
  name: string;
  modes: { id: string; name: string }[];
  defaultModeId: string;
  hiddenFromPublishing?: boolean;
}

export type RawColor = { r: number; g: number; b: number; a: number };

export type RawVariableValue =
  | { type: 'PRIMITIVE'; value: RawColor | number | string | boolean }
  | { type: 'ALIAS'; variableId: string };

export interface RawCodeSyntax {
  WEB?: string;
  iOS?: string;
  ANDROID?: string;
}

export interface RawVariable {
  id: string;
  name: string;
  collectionId: string;
  resolvedType: FigmaVariableType;
  description: string;
  scopes: string[];
  codeSyntax: RawCodeSyntax;
  hiddenFromPublishing?: boolean;
  /** value per mode id */
  valuesByMode: Record<string, RawVariableValue>;
}

export interface RawPaintStyle {
  id: string;
  name: string;
  description: string;
  /** simplified: only the first solid paint is captured for v1 */
  paints: { type: string; color?: RawColor; opacity?: number }[];
  boundVariableId?: string;
}

export interface RawTextStyle {
  id: string;
  name: string;
  description: string;
  fontFamily: string;
  fontWeight: number | string;
  fontSize: number;
  lineHeight: { unit: 'PIXELS' | 'PERCENT' | 'AUTO'; value?: number };
  letterSpacing: { unit: 'PIXELS' | 'PERCENT'; value: number };
  paragraphSpacing?: number;
  textDecoration?: string;
  textCase?: string;
}

export interface RawEffectStyle {
  id: string;
  name: string;
  description: string;
  effects: {
    type: 'DROP_SHADOW' | 'INNER_SHADOW' | 'LAYER_BLUR' | 'BACKGROUND_BLUR';
    color?: RawColor;
    offset?: { x: number; y: number };
    radius: number;
    spread?: number;
    visible?: boolean;
  }[];
}

export interface RawGridStyle {
  id: string;
  name: string;
  description: string;
  layoutGrids: {
    pattern: 'GRID' | 'COLUMNS' | 'ROWS';
    sectionSize?: number;
    count?: number;
    gutterSize?: number;
    offset?: number;
    alignment?: string;
  }[];
}

export type ComponentPropertyKind = 'BOOLEAN' | 'TEXT' | 'INSTANCE_SWAP' | 'VARIANT';

export interface RawComponentPropertyDef {
  name: string;
  kind: ComponentPropertyKind;
  defaultValue?: string | boolean;
  /** For VARIANT: enumerated options. For INSTANCE_SWAP: allowed component IDs. */
  options?: string[];
  required?: boolean;
}

export interface RawComponent {
  id: string;
  name: string;
  description: string;
  documentationLinks: string[];
  componentSetId: string | null;
  /** variant property values for this single component (e.g., {size:'sm', state:'default'}) */
  variantValues: Record<string, string>;
  remote?: boolean;
  codeConnectSrc?: string;
}

export interface RawComponentSet {
  id: string;
  name: string;
  description: string;
  documentationLinks: string[];
  /** property definitions covering both VARIANT props and BOOLEAN/TEXT/INSTANCE_SWAP props */
  propertyDefinitions: RawComponentPropertyDef[];
  remote?: boolean;
  codeConnectSrc?: string;
}

export interface RawSnapshot {
  source: RawSource;
  variableCollections: RawVariableCollection[];
  variables: RawVariable[];
  paintStyles: RawPaintStyle[];
  textStyles: RawTextStyle[];
  effectStyles: RawEffectStyle[];
  gridStyles: RawGridStyle[];
  components: RawComponent[];
  componentSets: RawComponentSet[];
}

// ---------------------------------------------------------------------------
// InternalModel — what the renderer consumes after normalization.
// Alias chains are resolved, classifications applied, values canonicalized.
// ---------------------------------------------------------------------------

export type TokenClass = 'primitive' | 'semantic' | 'component' | 'unclassified';

export type CanonicalValue =
  | { type: 'COLOR'; hex: string; alpha: number; rgba: string }
  | { type: 'FLOAT'; value: number }
  | { type: 'STRING'; value: string }
  | { type: 'BOOLEAN'; value: boolean };

export interface ResolvedAliasChain {
  /** ordered: [self, ...intermediates, primitive] */
  path: string[];
  brokenAt?: string;
}

export interface NormalizedToken {
  id: string;
  /** Full dotted path used for sorting and addressing, e.g. "color.primitive.blue.500" */
  path: string;
  /** Original Figma name, preserved for fidelity */
  rawName: string;
  collectionName: string;
  type: FigmaVariableType;
  description: string;
  scopes: string[];
  codeSyntax: RawCodeSyntax;
  classification: TokenClass;
  /** True when this variable aliases another in at least one mode */
  hasAlias: boolean;
  /** Per-mode resolution: alias chain (if any) + canonical value */
  byMode: Record<
    string,
    {
      aliasChain?: ResolvedAliasChain;
      value: CanonicalValue | null;
    }
  >;
}

export interface NormalizedMode {
  id: string;
  name: string;
  collectionId: string;
  collectionName: string;
}

export interface NormalizedTextStyle {
  id: string;
  name: string;
  description: string;
  fontFamily: string;
  fontWeight: string;
  fontSize: number;
  lineHeight: string;
  letterSpacing: string;
  paragraphSpacing: number | null;
  textDecoration: string | null;
  textCase: string | null;
}

export interface NormalizedEffectStyle {
  id: string;
  name: string;
  description: string;
  effects: {
    type: string;
    colorHex?: string;
    alpha?: number;
    offsetX?: number;
    offsetY?: number;
    radius: number;
    spread?: number;
  }[];
}

export interface NormalizedGridStyle {
  id: string;
  name: string;
  description: string;
  grids: {
    pattern: string;
    sectionSize?: number;
    count?: number;
    gutterSize?: number;
    offset?: number;
    alignment?: string;
  }[];
}

export interface NormalizedPaintStyle {
  id: string;
  name: string;
  description: string;
  hex: string | null;
  alpha: number | null;
  boundTokenPath: string | null;
}

export interface NormalizedComponent {
  id: string;
  name: string;
  description: string;
  documentationLinks: string[];
  setId: string | null;
  /** When part of a set, this component's variant property values */
  variantValues: Record<string, string>;
  codeConnectSrc: string | null;
}

export interface NormalizedComponentSet {
  id: string;
  name: string;
  description: string;
  documentationLinks: string[];
  variantProperties: { name: string; options: string[] }[];
  componentProperties: {
    name: string;
    kind: Exclude<ComponentPropertyKind, 'VARIANT'>;
    defaultValue?: string | boolean;
    required?: boolean;
    options?: string[];
  }[];
  presentCombinations: Record<string, string>[];
  missingCombinations: Record<string, string>[];
  codeConnectSrc: string | null;
}

export type ValidationSeverity = 'error' | 'warn' | 'info';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  target: string;
  message: string;
}

export interface InternalModel {
  source: RawSource;
  modes: NormalizedMode[];
  defaultModeName: string;
  modeNames: string[];
  tokens: NormalizedToken[];
  paintStyles: NormalizedPaintStyle[];
  textStyles: NormalizedTextStyle[];
  effectStyles: NormalizedEffectStyle[];
  gridStyles: NormalizedGridStyle[];
  components: NormalizedComponent[];
  componentSets: NormalizedComponentSet[];
  validation: ValidationIssue[];
  stats: {
    tokenCount: number;
    componentCount: number;
    issueCount: number;
  };
}

export interface RenderConfig {
  generatorVersion: string;
  generatedAt: string;
  includeHidden: boolean;
  modesToInclude: string[] | null;
  classification: {
    primitivePattern: RegExp;
    semanticPattern: RegExp;
    componentPattern: RegExp;
  };
}

export const DEFAULT_CLASSIFICATION = {
  primitivePattern: /^primitives?[\/.]/i,
  semanticPattern: /^(semantic|tokens)[\/.]/i,
  componentPattern: /^components?[\/.]/i,
};
