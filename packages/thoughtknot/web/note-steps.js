// The way that the user came from one note to the next (#3357), for Back in the bar of a note and in the side bar (#3851).

import { allResearch, untitled } from './common-words.js';
import { openViewId } from './note-views.js';
import { screenPlace } from './app-screens.js';
import { othersPlace } from './other-records.js';
import { isAllAreas } from './research-scope.js';

const MAX_STEPS = 50;

/** Where Back goes: the note this one was opened from, or the one that holds it. */
export function backTo(ctx, trail = ctx.screen.lastView?.trail || []) {
  const { local } = ctx;
  const step = local.steps.at(-1);
  if (step && step.to === local.activeContainerId) {
    if (isAllAreas(step.from)) return { id: step.from, title: allResearch() };
    const from =
      othersPlace(step.from) ?? screenPlace(step.from) ?? local.nodes.find((n) => n.id === step.from && !n.deleted_at);
    if (from) return { id: from.id, title: from.title || untitled() };
  }
  // It was opened from another screen, so going back goes there.
  if (local.cameFrom?.id === local.activeContainerId) return { title: local.cameFrom.title, run: local.cameFrom.run };
  return trail.at(-2) || null;
}

/** Keeps the way back, and the view that was open. A jump up the path that skips it starts again from there. */
export function recordStep(ctx, id, back) {
  const { local } = ctx;
  const last = local.steps.at(-1);
  if (last && last.to !== local.activeContainerId) local.steps = [];
  if (back) {
    const at = local.steps.findLastIndex((s) => s.from === id);
    local.steps = at > -1 ? local.steps.slice(0, at) : [];
  } else if (id !== local.activeContainerId) {
    const { activeContainerId: from } = local;
    local.steps = [...local.steps, { from, to: id, view: openViewId(ctx, from) }].slice(-MAX_STEPS);
  }
}
