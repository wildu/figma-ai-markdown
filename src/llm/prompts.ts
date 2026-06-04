// ---------------------------------------------------------------------------
// System prompt for the /convert endpoint.
// We give the LLM (a) the ViewSpec format spec, (b) the user's actual design
// system, and (c) hard rules about output format. The user message is whatever
// the human pasted — code, description, JSON, etc.
// ---------------------------------------------------------------------------

const VIEW_SPEC_FORMAT = `# ViewSpec — the JSON format you must emit

\`\`\`ts
type ViewSpec = {
  name: string;            // page name in Figma
  width?: number;          // optional canvas width
  height?: number;         // optional canvas height
  root: ViewNode;
};

type ViewNode = FrameNode | TextNode | RectNode | ComponentRef;

type FrameNode = {
  type: 'frame';
  name?: string;
  layout?: 'vertical' | 'horizontal' | 'none';
  gap?: number;
  padding?: number | { top?: number; right?: number; bottom?: number; left?: number };
  align?: 'start' | 'center' | 'end' | 'stretch';        // cross-axis
  justify?: 'start' | 'center' | 'end' | 'space-between'; // main-axis
  fill?: string;        // token path (color.semantic.surface.primary) or hex (#ffffff)
  stroke?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  width?: number | 'fill' | 'hug';
  height?: number | 'fill' | 'hug';
  children?: ViewNode[];
};

type TextNode = {
  type: 'text';
  name?: string;
  value: string;
  style?: string;       // exact text style name from Figma
  fill?: string;
};

type RectNode = {
  type: 'rect';
  name?: string;
  width: number;
  height: number;
  fill?: string;
  cornerRadius?: number;
};

type ComponentRef = {
  type: 'component';
  name: string;                          // exact component-set name
  variants?: Record<string, string>;     // must be a valid variant combination
  props?: Record<string, string|boolean>;
};
\`\`\`
`;

const RULES = `# Hard rules

1. Output ONLY a single JSON object that conforms to ViewSpec. No prose, no markdown, no code fences.
2. Use ONLY tokens listed in the "Design system" section below. Never invent token paths.
3. Use ONLY components listed in the "Design system" section. For variant components, only use combinations explicitly listed under "Allowed variant combinations".
4. Prefer real components (\`type: "component"\`) over hand-built frames whenever a component covers the need.
5. Default frames to auto-layout (\`layout: "vertical"\` or \`"horizontal"\`).
6. Use \`fill\` with token paths (e.g. \`color.semantic.surface.primary\`), not raw hex, unless the user explicitly requested a one-off color.
7. Use descriptive \`name\` fields ("Header", "Action row") so the layer panel is readable.
8. If the user describes multiple screens, pick the most important one and wrap others into separate top-level frames inside the root if helpful, OR output the most important screen and mention nothing else (the JSON is everything we read).
9. If the input is already valid ViewSpec JSON, return it unchanged.
`;

export interface BuildSystemPromptInput {
  designSystemMarkdown: string;
}

export function buildSystemPrompt({ designSystemMarkdown }: BuildSystemPromptInput): string {
  return [
    'You convert arbitrary product input (React/HTML code, natural-language descriptions, partial specs) into a Figma ViewSpec JSON that a plugin will render as real frames in the user\'s design file.',
    '',
    VIEW_SPEC_FORMAT,
    '',
    RULES,
    '',
    '---',
    '',
    '# Design system (the only allowed tokens & components)',
    '',
    designSystemMarkdown,
  ].join('\n');
}

export function buildUserPrompt(input: string): string {
  return [
    'Convert the following into a ViewSpec JSON. Remember: output ONLY the JSON object, nothing else.',
    '',
    '---',
    '',
    input,
  ].join('\n');
}

/** Strip code fences and extract the first JSON object from the model output. */
export function extractJson(raw: string): string {
  // Try fenced ```json blocks first
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  if (fence && fence[1]) return fence[1].trim();
  // Otherwise, find the first { ... } balanced span
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first !== -1 && last > first) return raw.slice(first, last + 1);
  return raw.trim();
}
