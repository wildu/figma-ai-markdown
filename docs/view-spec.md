# ViewSpec — JSON format for importing AI-generated designs into Figma

Paste this whole document into your AI chat alongside `design-system.md`. The AI will then produce JSON that the plugin can validate and place on a Figma canvas as editable frames.

## Top-level shape

```json
{
  "name": "Login screen",
  "width": 375,
  "height": 812,
  "root": { "type": "frame", "...": "..." }
}
```

- `name` — page name in Figma (required)
- `width` / `height` — optional canvas size hint for the root frame
- `root` — single root node (usually a frame)

## Node types

### `frame` — auto-layout container

```json
{
  "type": "frame",
  "name": "Card",
  "layout": "vertical",
  "gap": 16,
  "padding": 24,
  "align": "start",
  "justify": "start",
  "fill": "color.semantic.surface.primary",
  "stroke": "color.semantic.border.subtle",
  "strokeWidth": 1,
  "cornerRadius": 8,
  "width": "fill",
  "height": "hug",
  "children": []
}
```

| Field | Values |
|---|---|
| `layout` | `"vertical"` \| `"horizontal"` \| `"none"` (absolute) |
| `gap` | number (px between children) |
| `padding` | number, or `{top,right,bottom,left}` |
| `align` | `"start"` \| `"center"` \| `"end"` \| `"stretch"` (cross-axis) |
| `justify` | `"start"` \| `"center"` \| `"end"` \| `"space-between"` (main-axis) |
| `fill` / `stroke` | token path (`color.semantic.surface.primary`) or hex (`#ffffff`) |
| `cornerRadius` | number |
| `width` / `height` | number, `"fill"`, or `"hug"` |

### `text`

```json
{
  "type": "text",
  "value": "Welcome back",
  "style": "Heading/Large",
  "fill": "color.semantic.text.primary"
}
```

- `style` — exact text style name from Figma (omit to use defaults)
- `fill` — token path or hex

### `rect` — solid shape (use sparingly; prefer frames)

```json
{ "type": "rect", "width": 40, "height": 40, "fill": "color.primitive.gray.200", "cornerRadius": 20 }
```

### `component` — instance of a real component from the design system

```json
{
  "type": "component",
  "name": "Button",
  "variants": { "size": "md", "variant": "primary" },
  "props": { "label": "Sign in", "iconLeading": false }
}
```

- `name` — exact component-set name (case-sensitive)
- `variants` — must match an existing variant combination (the plugin will reject unknown ones)
- `props` — values for non-variant component properties

## Rules for AI

1. **Use only tokens from the design system.** Never invent a token path.
2. **Use only components from the design system.** Check `componentSets` for valid `variantProperties` combinations.
3. **Prefer `component` over `frame`+`text`** when a real component covers the need.
4. **Always use tokens for `fill`/`stroke`**, not hex, unless explicitly asked for a one-off color.
5. **Default frames to auto-layout** (`layout: "vertical"` or `"horizontal"`) unless absolute positioning is required.
6. **Keep `name` fields descriptive** ("Header", "Action row") so designers can navigate the layer panel.

## Example: minimal login screen

```json
{
  "name": "Login",
  "width": 375,
  "height": 812,
  "root": {
    "type": "frame",
    "name": "Login screen",
    "layout": "vertical",
    "padding": 24,
    "gap": 16,
    "fill": "color.semantic.surface.primary",
    "width": 375,
    "height": 812,
    "children": [
      { "type": "text", "value": "Welcome back", "style": "Heading/Large" },
      { "type": "text", "value": "Sign in to continue", "style": "Body/Medium", "fill": "color.semantic.text.secondary" },
      { "type": "component", "name": "Input", "variants": { "size": "md" }, "props": { "label": "Email" } },
      { "type": "component", "name": "Input", "variants": { "size": "md" }, "props": { "label": "Password" } },
      { "type": "component", "name": "Button", "variants": { "size": "md", "variant": "primary" }, "props": { "label": "Sign in" } }
    ]
  }
}
```
