// What a note shows with: its own layout and borders, and what is set for now over them, such as a calm view (#3115, #3851).

import { wordsFor } from './words.js';

const say = wordsFor('viewOverrides', {
  calm: 'Calm Focus',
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
