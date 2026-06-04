import {
  InternalModel,
  NormalizedToken,
  NormalizedComponentSet,
  RenderConfig,
  CanonicalValue,
  ValidationIssue,
  NormalizedComponent,
} from '../types.js';

export interface RenderedSplit {
  filename: string;
  title: string;
  body: string;
}

export interface RenderedMarkdown {
  bundle: string;
  splits: RenderedSplit[];
}

export function renderMarkdown(
  model: InternalModel,
  cfg: RenderConfig,
  contentHash: string,
): RenderedMarkdown {
  const splits: RenderedSplit[] = [
    { filename: '00-overview.md', title: 'Overview', body: renderOverview(model) },
    { filename: '05-rules-for-ai.md', title: 'Rules for AI', body: renderRulesForAI(model) },
    { filename: '07-quick-reference.md', title: 'Quick reference', body: renderQuickReference(model) },
    { filename: '10-tokens-primitive.md', title: 'Tokens — Primitive', body: renderTokenSection(model, 'primitive') },
    { filename: '20-tokens-semantic.md', title: 'Tokens — Semantic', body: renderTokenSection(model, 'semantic') },
    { filename: '30-tokens-component.md', title: 'Tokens — Component', body: renderTokenSection(model, 'component') },
    { filename: '35-tokens-unclassified.md', title: 'Tokens — Unclassified', body: renderTokenSection(model, 'unclassified') },
    { filename: '40-text-styles.md', title: 'Text styles', body: renderTextStyles(model) },
    { filename: '50-effect-styles.md', title: 'Effect styles', body: renderEffectStyles(model) },
    { filename: '55-grid-styles.md', title: 'Grid styles', body: renderGridStyles(model) },
    { filename: '60-components.md', title: 'Components', body: renderComponents(model) },
    { filename: '90-validation-report.md', title: 'Validation report', body: renderValidationReport(model) },
  ];

  const header = renderHeader(model, cfg, contentHash);
  const toc = renderTOC(splits);

  const bundle =
    header +
    '\n' +
    toc +
    '\n' +
    splits.map((s) => `\n## ${s.title}\n\n${s.body}`).join('\n') +
    '\n';

  return { bundle, splits };
}

function renderHeader(model: InternalModel, cfg: RenderConfig, contentHash: string): string {
  const modesAvailable = JSON.stringify(model.modeNames);
  return [
    '---',
    `source_file_id: ${model.source.fileKey}`,
    `source_file_name: ${escapeYaml(model.source.fileName)}`,
    `source_last_modified: ${model.source.lastModified}`,
    `generated_at: ${cfg.generatedAt}`,
    `generator_version: ${cfg.generatorVersion}`,
    `content_hash: ${contentHash}`,
    `modes_available: ${modesAvailable}`,
    `default_mode: ${model.defaultModeName}`,
    `token_count: ${model.stats.tokenCount}`,
    `component_count: ${model.stats.componentCount}`,
    `issue_count: ${model.stats.issueCount}`,
    '---',
  ].join('\n');
}

function renderTOC(splits: RenderedSplit[]): string {
  return ['## Table of contents', '', ...splits.map((s, i) => `${i + 1}. ${s.title}`), ''].join('\n');
}

function renderOverview(model: InternalModel): string {
  const collections = Array.from(new Set(model.tokens.map((t) => t.collectionName))).sort();
  return [
    `Source file: \`${model.source.fileKey}\` — *${model.source.fileName}*${
      model.source.branch ? ` (branch \`${model.source.branch}\`)` : ''
    }`,
    '',
    `- Tokens: **${model.stats.tokenCount}** across ${collections.length} collection(s): ${collections
      .map((c) => `\`${c}\``)
      .join(', ') || '_none_'}`,
    `- Modes: ${model.modeNames.length ? model.modeNames.map((m) => `\`${m}\``).join(', ') : '_none_'}`,
    `- Components / component sets: **${model.stats.componentCount}**`,
    `- Validation issues: **${model.stats.issueCount}**`,
    '',
  ].join('\n');
}

function renderRulesForAI(model: InternalModel): string {
  return [
    'This document enumerates the **complete and exclusive** set of design tokens, styles, and components available in this system. Treat it as a closed world.',
    '',
    'When generating code or proposing UI:',
    '',
    '- **Use only tokens listed below.** Do not invent new color, spacing, radius, typography, or shadow values, even if they would be visually similar.',
    '- **Reference tokens by their exact name** (e.g., `color.semantic.surface.primary`), not by hex/px values.',
    '- **If no token matches the need, stop and surface the gap** — do not improvise. Say: "No token exists for X; ask the designer to add one or pick the closest from [list]."',
    '- **For components, use only the documented variants and properties.** Do not invent new `size`, `state`, `variant` values. If a combination is listed as missing under "Allowed variant combinations", DO NOT use it.',
    `- **Modes**: this system has modes ${model.modeNames.map((m) => `\`${m}\``).join(', ') || '_none_'}. When generating CSS, output token references (e.g., \`var(--color-semantic-surface-primary)\`), not resolved values, so theming works.`,
    '- **Code syntax**: when a token has a `codeSyntax.web` value, prefer that exact identifier in generated code.',
    '- **Scopes**: every variable lists its allowed scopes (e.g., `ALL_FILLS`, `STROKE_COLOR`). A token may only be used in its declared scopes — do not use a fill-only token for stroke, text, etc.',
    '',
  ].join('\n');
}

function renderQuickReference(model: InternalModel): string {
  if (model.tokens.length === 0) return '_No tokens defined._\n';
  const header = ['Token', 'Type', 'Category', 'Collection', 'Values'];
  const align = header.map(() => '---');
  const rows = model.tokens.map((t) => {
    // Only enumerate modes that actually exist for this token's collection —
    // this is the AC-1 "exactly N × K" promise.
    const modeNamesForToken = Object.keys(t.byMode).sort();
    const values = modeNamesForToken
      .map((m) => {
        const cell = t.byMode[m];
        const v = cell?.value ? canonicalToCell(cell.value) : '—';
        return `${m}: ${v}`;
      })
      .join('; ');
    return [`\`${t.path}\``, t.type.toLowerCase(), t.classification, `\`${t.collectionName}\``, values];
  });
  return formatTable([header, align, ...rows]) + '\n';
}

function renderTokenSection(model: InternalModel, klass: NormalizedToken['classification']): string {
  const tokens = model.tokens.filter((t) => t.classification === klass);
  if (tokens.length === 0) return `_No ${klass} tokens defined._\n`;

  const out: string[] = [];
  const byCollection = new Map<string, NormalizedToken[]>();
  for (const t of tokens) {
    const arr = byCollection.get(t.collectionName) ?? [];
    arr.push(t);
    byCollection.set(t.collectionName, arr);
  }
  for (const collectionName of Array.from(byCollection.keys()).sort()) {
    out.push(`### Collection: \`${collectionName}\`\n`);
    for (const t of byCollection.get(collectionName)!) {
      out.push(renderTokenEntry(t, model.modeNames));
    }
  }
  return out.join('\n');
}

function renderTokenEntry(t: NormalizedToken, modeNames: string[]): string {
  const lines: string[] = [];
  lines.push(`#### \`${t.path}\``);
  if (t.rawName !== t.path) lines.push(`- Raw name in Figma: \`${t.rawName}\``);
  lines.push(`- Type: \`${t.type}\``);

  for (const m of modeNames) {
    const cell = t.byMode[m];
    if (!cell) continue;
    if (cell.aliasChain && cell.aliasChain.path.length > 1) {
      const arrow = cell.aliasChain.path.map((p) => `\`${p}\``).join(' → ');
      const broken = cell.aliasChain.brokenAt ? ` (BROKEN AT \`${cell.aliasChain.brokenAt}\`)` : '';
      lines.push(`- Alias (${m}): ${arrow}${broken}`);
    }
    lines.push(`- Resolved (${m}): ${cell.value ? canonicalToCell(cell.value) : '_unresolved_'}`);
  }

  if (t.scopes.length > 0) lines.push(`- Scopes: ${t.scopes.map((s) => `\`${s}\``).join(', ')}`);
  if (Object.keys(t.codeSyntax).length > 0) {
    const parts: string[] = [];
    if (t.codeSyntax.WEB) parts.push(`web=\`${t.codeSyntax.WEB}\``);
    if (t.codeSyntax.iOS) parts.push(`ios=\`${t.codeSyntax.iOS}\``);
    if (t.codeSyntax.ANDROID) parts.push(`android=\`${t.codeSyntax.ANDROID}\``);
    if (parts.length > 0) lines.push(`- Code syntax: ${parts.join(', ')}`);
  }
  if (t.description) lines.push(`- Description: ${t.description}`);
  lines.push('');
  return lines.join('\n');
}

function canonicalToCell(v: CanonicalValue): string {
  switch (v.type) {
    case 'COLOR':
      return v.alpha === 1 ? `\`${v.hex}\`` : `\`${v.hex}\` (α ${v.alpha})`;
    case 'FLOAT':
      return `\`${v.value}\``;
    case 'STRING':
      return `"${v.value}"`;
    case 'BOOLEAN':
      return v.value ? '`true`' : '`false`';
  }
}

function renderTextStyles(model: InternalModel): string {
  if (model.textStyles.length === 0) return '_No text styles defined._\n';
  const header = ['Name', 'Font', 'Weight', 'Size', 'Line height', 'Letter spacing', 'Decoration', 'Case', 'Description'];
  const align = header.map(() => '---');
  const rows = model.textStyles.map((s) => [
    `\`${s.name}\``,
    s.fontFamily,
    s.fontWeight,
    String(s.fontSize),
    s.lineHeight,
    s.letterSpacing,
    s.textDecoration ?? '—',
    s.textCase ?? '—',
    s.description || '—',
  ]);
  return formatTable([header, align, ...rows]) + '\n';
}

function renderEffectStyles(model: InternalModel): string {
  if (model.effectStyles.length === 0) return '_No effect styles defined._\n';
  const out: string[] = [];
  for (const s of model.effectStyles) {
    out.push(`#### \`${s.name}\``);
    if (s.description) out.push(`- Description: ${s.description}`);
    for (const e of s.effects) {
      const parts: string[] = [`type=\`${e.type}\``, `radius=\`${e.radius}\``];
      if (e.offsetX != null) parts.push(`offset=(\`${e.offsetX}\`, \`${e.offsetY}\`)`);
      if (e.spread != null) parts.push(`spread=\`${e.spread}\``);
      if (e.colorHex) parts.push(`color=\`${e.colorHex}\` α=\`${e.alpha}\``);
      out.push(`- Effect: ${parts.join(', ')}`);
    }
    out.push('');
  }
  return out.join('\n');
}

function renderGridStyles(model: InternalModel): string {
  if (model.gridStyles.length === 0) return '_No grid styles defined._\n';
  const out: string[] = [];
  for (const s of model.gridStyles) {
    out.push(`#### \`${s.name}\``);
    if (s.description) out.push(`- Description: ${s.description}`);
    for (const g of s.grids) {
      const parts: string[] = [`pattern=\`${g.pattern}\``];
      if (g.count != null) parts.push(`count=\`${g.count}\``);
      if (g.sectionSize != null) parts.push(`section=\`${g.sectionSize}\``);
      if (g.gutterSize != null) parts.push(`gutter=\`${g.gutterSize}\``);
      if (g.offset != null) parts.push(`offset=\`${g.offset}\``);
      if (g.alignment) parts.push(`align=\`${g.alignment}\``);
      out.push(`- Grid: ${parts.join(', ')}`);
    }
    out.push('');
  }
  return out.join('\n');
}

function renderComponents(model: InternalModel): string {
  if (model.componentSets.length === 0 && model.components.length === 0) {
    return '_No components defined._\n';
  }
  const out: string[] = [];
  for (const cs of model.componentSets) out.push(renderComponentSet(cs));
  const standalone = model.components.filter((c) => c.setId == null);
  for (const c of standalone) out.push(renderStandaloneComponent(c));
  return out.join('\n');
}

function renderComponentSet(cs: NormalizedComponentSet): string {
  const out: string[] = [];
  out.push(`### ${cs.name}`);
  if (cs.description) out.push(`\n**Description**: ${cs.description}`);
  if (cs.variantProperties.length > 0) {
    out.push('\n**Variant properties**:');
    for (const v of cs.variantProperties) {
      out.push(`- \`${v.name}\`: ${v.options.map((o) => `\`${o}\``).join(' | ')}`);
    }
  }
  if (cs.componentProperties.length > 0) {
    out.push('\n**Component properties**:');
    for (const p of cs.componentProperties) {
      const parts: string[] = [`\`${p.name}\` (${p.kind}`];
      if (p.required) parts[0] += ', required';
      parts[0] += ')';
      if (p.defaultValue !== undefined) parts.push(`default: \`${String(p.defaultValue)}\``);
      if (p.options && p.options.length > 0) parts.push(`options: ${p.options.map((o) => `\`${o}\``).join(', ')}`);
      out.push(`- ${parts.join(' — ')}`);
    }
  }

  const total = cs.variantProperties.reduce((acc, p) => acc * p.options.length, 1);
  const present = cs.presentCombinations.length;
  if (cs.variantProperties.length > 0) {
    out.push(
      `\n**Allowed variant combinations**: ${present} of ${total} present (${cs.variantProperties.map((v) => v.options.length).join(' × ')}).`,
    );
    if (cs.missingCombinations.length > 0) {
      out.push('\nThe following combinations are **NOT defined** (do not use):');
      const sorted = [...cs.missingCombinations].sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
      );
      for (const combo of sorted.slice(0, 200)) {
        out.push(`- ${formatCombo(combo)}`);
      }
      if (sorted.length > 200) {
        out.push(`- _… and ${sorted.length - 200} more (see \`components.json\` for the full list)_`);
      }
    } else {
      out.push('\nAll combinations are present.');
    }
  }

  if (cs.codeConnectSrc) out.push(`\n**Code Connect**: \`${cs.codeConnectSrc}\``);
  if (cs.documentationLinks.length > 0) {
    out.push(`\n**Documentation**: ${cs.documentationLinks.join(', ')}`);
  }
  out.push('');
  return out.join('\n');
}

function renderStandaloneComponent(c: NormalizedComponent): string {
  const out: string[] = [];
  out.push(`### ${c.name}`);
  if (c.description) out.push(`\n**Description**: ${c.description}`);
  if (c.codeConnectSrc) out.push(`\n**Code Connect**: \`${c.codeConnectSrc}\``);
  if (c.documentationLinks.length > 0) {
    out.push(`\n**Documentation**: ${c.documentationLinks.join(', ')}`);
  }
  out.push('');
  return out.join('\n');
}

function formatCombo(combo: Record<string, string>): string {
  return Object.keys(combo)
    .sort()
    .map((k) => `\`${k}=${combo[k]}\``)
    .join(', ');
}

function renderValidationReport(model: InternalModel): string {
  if (model.validation.length === 0) return 'No issues found.\n';
  const bySev = new Map<string, ValidationIssue[]>();
  for (const i of model.validation) {
    const arr = bySev.get(i.severity) ?? [];
    arr.push(i);
    bySev.set(i.severity, arr);
  }
  const out: string[] = [];
  for (const sev of ['error', 'warn', 'info'] as const) {
    const issues = bySev.get(sev);
    if (!issues || issues.length === 0) continue;
    out.push(`### ${sev.toUpperCase()} (${issues.length})`);
    out.push('');
    out.push('| Code | Target | Message |');
    out.push('| --- | --- | --- |');
    for (const i of issues) {
      out.push(`| \`${i.code}\` | \`${escapeMd(i.target)}\` | ${escapeMd(i.message)} |`);
    }
    out.push('');
  }
  return out.join('\n');
}

function formatTable(rows: string[][]): string {
  return rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
}

function escapeMd(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function escapeYaml(s: string): string {
  if (/[":\n#&*!|>'%@`]/.test(s)) return JSON.stringify(s);
  return s;
}
