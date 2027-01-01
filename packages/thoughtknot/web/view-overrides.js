// Reader View Overrides (view_overrides) state & bar: Reset · Save as My View · Update Default (#3115 Slice 4).

import { wordsFor } from './words.js';

const say = wordsFor('viewOverrides', {
  calm: 'Calm Focus',
  myView: 'My View',
  temporary: 'Temporary View',
  savedViews: 'Saved views',
  savedView: 'The saved view',
  reset: 'Reset',
  saveMine: 'Save as my view',
  keep: 'Keep for this note',
});

function parseDeltas(raw) {
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw || {};
  } catch {
    return {};
  }
}

/** Merges a Container's default layout/chrome/nesting with an active Reader View Override. */
export function resolveEffectiveView(container, activeOverride = null) {
  const baseLayout = container?.default_layout || 'flow';
  const baseChrome = container?.default_chrome || 'whisper';
  const baseNesting = container?.nesting_style || 'indented';
  if (!activeOverride) {
    return {
      layout_mode: baseLayout,
      chrome: baseChrome,
      nesting_style: baseNesting,
      calmMode: false,
      deltas: {},
      isOverridden: false,
    };
  }
  const deltas = parseDeltas(activeOverride.deltas_json);
  const layout_mode = activeOverride.layout_mode || baseLayout;
  const chrome = activeOverride.chrome || baseChrome;
  const nesting_style = activeOverride.nesting_style || baseNesting;
  const calmMode = Boolean(deltas.calm_mode);
  const isOverridden =
    layout_mode !== baseLayout ||
    chrome !== baseChrome ||
    nesting_style !== baseNesting ||
    calmMode ||
    Boolean(activeOverride.name);
  return { layout_mode, chrome, nesting_style, calmMode, deltas, isOverridden };
}

/** Builds a temporary 1-click Calm / Focus Mode override (unbounded chrome, hides inactive ink/comments, dims outside). */
export function createCalmModeOverride(targetContainerId, { ownerId = 'reader' } = {}) {
  return {
    id: `vo-calm-${targetContainerId}`,
    target_container_id: targetContainerId,
    owner_id: ownerId,
    name: say('calm'),
    layout_mode: null,
    chrome: 'unbounded',
    nesting_style: 'flush',
    deltas_json: JSON.stringify({
      calm_mode: true,
      hide_inactive_ink: true,
      hide_comments: true,
      dim_outside_active: true,
    }),
    persistence: 'ephemeral',
    bin_state: 'open',
  };
}

/** Builds the payload for "Save as My View" (persisted personal view_override). */
export function buildSaveMyViewPayload(containerId, override, { ownerId = 'reader', name = '' } = {}) {
  return {
    target_container_id: containerId,
    owner_id: ownerId === 'default' ? 'reader' : ownerId,
    name: String(name || override?.name || say('myView')).trim(),
    layout_mode: override?.layout_mode ?? null,
    chrome: override?.chrome ?? null,
    nesting_style: override?.nesting_style ?? null,
    deltas_json: parseDeltas(override?.deltas_json),
    persistence: 'saved',
    bin_state: 'open',
  };
}

/** Builds the node PATCH payload for "Update Default" (editors only). */
export function buildUpdateDefaultPatch(container, override) {
  const effective = resolveEffectiveView(container, override);
  return {
    default_layout: effective.layout_mode,
    default_chrome: effective.chrome,
    nesting_style: effective.nesting_style,
  };
}

/** Renders the compact Reader View Override bar with Reset · Save as My View · Update Default (for editors). */
export function renderViewOverrideBar({
  doc = globalThis.document,
  targetEl,
  container,
  activeOverride = null,
  savedOverrides = [],
  canEditDefault = true,
  callbacks = {},
}) {
  if (!targetEl) return;
  targetEl.textContent = '';
  const eff = resolveEffectiveView(container, activeOverride);
  if (!eff.isOverridden && savedOverrides.length === 0) {
    targetEl.hidden = true;
    return;
  }
  targetEl.hidden = false;
  const bar = doc.createElement('div');
  bar.className = `tk-override-bar${eff.calmMode ? ' is-calm' : ''}`;

  const label = doc.createElement('span');
  label.className = 'tk-override-label';
  const modeTag = eff.calmMode ? say('calm') : activeOverride?.name || say('temporary');
  label.textContent = modeTag;
  bar.appendChild(label);

  if (savedOverrides.length > 0) {
    const sel = doc.createElement('select');
    sel.setAttribute('aria-label', say('savedViews'));
    const optDef = doc.createElement('option');
    optDef.value = '';
    optDef.textContent = say('savedView');
    sel.appendChild(optDef);
    for (const ov of savedOverrides) {
      const opt = doc.createElement('option');
      opt.value = ov.id;
      opt.textContent = ov.name || ov.id;
      if (activeOverride?.id === ov.id) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.onchange = () => callbacks.onSelectSaved?.(sel.value || null);
    bar.appendChild(sel);
  }

  const actions = doc.createElement('div');
  actions.className = 'tk-override-actions';

  const btnReset = doc.createElement('button');
  btnReset.type = 'button';
  btnReset.className = 'btn-tiny';
  btnReset.textContent = say('reset');
  btnReset.onclick = () => callbacks.onReset?.();
  actions.appendChild(btnReset);

  const btnSave = doc.createElement('button');
  btnSave.type = 'button';
  btnSave.className = 'btn-tiny';
  btnSave.textContent = say('saveMine');
  btnSave.onclick = () => callbacks.onSaveMyView?.(buildSaveMyViewPayload(container.id, activeOverride));
  actions.appendChild(btnSave);

  if (canEditDefault) {
    const btnDefault = doc.createElement('button');
    btnDefault.type = 'button';
    btnDefault.className = 'btn-tiny btn-primary';
    btnDefault.textContent = say('keep');
    btnDefault.onclick = () => callbacks.onUpdateDefault?.(buildUpdateDefaultPatch(container, activeOverride));
    actions.appendChild(btnDefault);
  }

  bar.appendChild(actions);
  targetEl.appendChild(bar);
}
