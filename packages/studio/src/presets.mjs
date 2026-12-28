// Declarative Publisher Page Preset Registry (spec/36-compatible: uses dedicated `page_presets`,
// never overloads `templates` or `layouts.fmt`). Presets can be registered in code or loaded from
// stored `page_presets` records.

import { Refusal, isPlainObject, isSafeId } from './schema.mjs';

export const VALID_SPANS = Object.freeze(['full', 'half', 'third', 'float-left', 'float-right']);
export const VALID_WRAPS = Object.freeze(['around', 'break']);
export const VALID_RENDERERS = Object.freeze(['prose', 'card', 'table', 'roadmap', 'kanban', 'ink', 'image']);

export const BUILTIN_PRESETS = Object.freeze({
  'tufte-doc': Object.freeze({
    preset_id: 'tufte-doc',
    name: 'Tufte Document (Margin Notes)',
    version: '1.0.0',
    description: 'Single reading column with wide right margin rail for reader notes and actions.',
    grid: { columns: 1, gap: '18px', max_width: '1160px', margin_rail: true },
    defaults: {
      prose: { span: 'full', wrap: 'break' },
      image: { span: 'full', wrap: 'break' },
      table: { span: 'full', wrap: 'break' },
      card: { span: 'full', wrap: 'break' },
      ink: { span: 'full', wrap: 'break', overlay: 'optional' },
    },
    print: { size: 'A4', orientation: 'portrait', include_notes: ['note'] },
  }),
  'magazine-brief': Object.freeze({
    preset_id: 'magazine-brief',
    name: '2-Column Magazine Brief',
    version: '1.0.0',
    description: 'Publisher-style multi-column brief where prose wraps cleanly around floated images and charts.',
    grid: { columns: 2, gap: '20px', max_width: '1200px', margin_rail: false },
    defaults: {
      prose: { span: 'half', wrap: 'around' },
      image: { span: 'float-right', width: '42%', wrap: 'around' },
      table: { span: 'full', wrap: 'break' },
      card: { span: 'half', wrap: 'break' },
      ink: { span: 'float-left', width: '40%', wrap: 'around', overlay: 'optional' },
    },
    print: { size: 'A4', orientation: 'portrait', include_notes: ['note'] },
  }),
  'dashboard-grid': Object.freeze({
    preset_id: 'dashboard-grid',
    name: 'Executive Dashboard Grid',
    version: '1.0.0',
    description: 'Responsive executive grid combining live Mission tables, KPI cards, roadmaps, and research queues.',
    grid: { columns: 3, gap: '16px', max_width: '1400px', margin_rail: false },
    defaults: {
      prose: { span: 'third', wrap: 'break' },
      image: { span: 'third', wrap: 'break' },
      table: { span: 'full', wrap: 'break' },
      card: { span: 'third', wrap: 'break' },
      ink: { span: 'half', wrap: 'break', overlay: 'optional' },
    },
    print: { size: 'A4', orientation: 'landscape', include_notes: ['note'] },
  }),
  'freeform-canvas': Object.freeze({
    preset_id: 'freeform-canvas',
    name: 'Freeform Ink Canvas',
    version: '1.0.0',
    description: 'Spatial pan/zoom whiteboard with obstacle-aware connectors and active freehand ink layer.',
    grid: { columns: 0, gap: '0px', max_width: 'none', margin_rail: false, spatial: true },
    defaults: {
      prose: { span: 'third', wrap: 'break' },
      image: { span: 'third', wrap: 'break' },
      table: { span: 'half', wrap: 'break' },
      card: { span: 'third', wrap: 'break' },
      ink: { span: 'full', wrap: 'break', overlay: 'active' },
    },
    print: { size: 'A3', orientation: 'landscape', include_notes: [] },
  }),
});

export function validatePreset(preset) {
  if (!isPlainObject(preset)) throw new Refusal('schema', 'Preset must be an object.');
  if (!isSafeId(preset.preset_id)) throw new Refusal('schema', `Invalid preset_id: ${String(preset.preset_id)}`);
  if (typeof preset.name !== 'string' || !preset.name.trim()) {
    throw new Refusal('schema', 'Preset name is required.');
  }
  if (!isPlainObject(preset.grid)) throw new Refusal('schema', 'Preset grid configuration is required.');
  const cols = preset.grid.columns;
  if (!Number.isInteger(cols) || cols < 0 || cols > 12) {
    throw new Refusal('schema', 'Preset grid.columns must be an integer between 0 and 12.');
  }
  if (preset.defaults !== undefined && !isPlainObject(preset.defaults)) {
    throw new Refusal('schema', 'Preset defaults must be an object.');
  }
  for (const [kind, cfg] of Object.entries(preset.defaults || {})) {
    if (!isPlainObject(cfg)) throw new Refusal('schema', `Preset defaults.${kind} must be an object.`);
    if (cfg.span && !VALID_SPANS.includes(cfg.span)) {
      throw new Refusal('schema', `Invalid preset span "${cfg.span}" for ${kind}.`);
    }
    if (cfg.wrap && !VALID_WRAPS.includes(cfg.wrap)) {
      throw new Refusal('schema', `Invalid preset wrap "${cfg.wrap}" for ${kind}.`);
    }
  }
  return preset;
}

export class PresetRegistry {
  constructor(customPresets = []) {
    this._presets = new Map(Object.entries(BUILTIN_PRESETS));
    for (const preset of customPresets) {
      this.register(preset);
    }
  }

  register(preset) {
    const valid = validatePreset(preset);
    this._presets.set(valid.preset_id, Object.freeze({ ...valid }));
    return valid;
  }

  get(presetId) {
    return this._presets.get(presetId) || this._presets.get('tufte-doc');
  }

  list() {
    return [...this._presets.values()];
  }
}

export function resolveBlockLayout(preset, rendererKind, layoutOverride = null) {
  const defaults = (preset?.defaults && preset.defaults[rendererKind]) || { span: 'full', wrap: 'break' };
  const span =
    layoutOverride?.span && VALID_SPANS.includes(layoutOverride.span) ? layoutOverride.span : defaults.span || 'full';
  const wrap =
    layoutOverride?.wrap && VALID_WRAPS.includes(layoutOverride.wrap) ? layoutOverride.wrap : defaults.wrap || 'break';
  const renderer =
    layoutOverride?.renderer && VALID_RENDERERS.includes(layoutOverride.renderer)
      ? layoutOverride.renderer
      : rendererKind;
  return {
    span,
    wrap,
    renderer,
    width: layoutOverride?.width || defaults.width || null,
    collapsed: Boolean(layoutOverride?.collapsed),
    x: typeof layoutOverride?.x === 'number' ? layoutOverride.x : null,
    y: typeof layoutOverride?.y === 'number' ? layoutOverride.y : null,
    w: typeof layoutOverride?.w === 'number' ? layoutOverride.w : null,
    h: typeof layoutOverride?.h === 'number' ? layoutOverride.h : null,
  };
}
