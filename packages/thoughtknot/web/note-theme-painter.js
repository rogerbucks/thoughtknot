// The format painter (#3380): copies the style of one item to others. It copies only what was changed by hand, so each of
// them keeps following its own theme for the rest. Pressed twice quickly it stays on until Esc.

import { ITEM } from './note-screen-pick.js';
import { sizable } from './note-screen-size.js';
import { undoThis } from './note-screen-undo.js';
import { saveStyle } from './note-theme.js';
import { USUAL } from './note-theme-values.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const TWICE_MS = 500;

export const isPainting = ({ local }) => Boolean(local.painter);

function stop(ctx) {
  if (!ctx.local.painter) return;
  ctx.local.painter.end();
  ctx.local.painter = null;
  ctx.hostEl.classList.remove('is-painting');
  ctx.drawItemBar();
}

/** Every property, so that what the first item doesn't have is taken off the other one. */
const wholeOf = (style) => ({ ...Object.fromEntries(Object.keys(USUAL).map((key) => [key, null])), ...style });

async function paint(ctx, el) {
  const { painter } = ctx.local;
  const it = el && sizable(ctx, el);
  if (!it || painter.isBusy) return;
  if (!painter.stays) stop(ctx);
  painter.isBusy = true;
  const [node] = it.what.nodes;
  // Several items that are selected are for the panel. The painter does the one that is pressed.
  const what = { ...it.what, nodes: [node] };
  try {
    await ctx.asStep(() => saveStyle(ctx, { what, el }, wholeOf(painter.style)));
    const message = `"${node.title || 'Untitled'}" now has the same style.`;
    showUndoToast({ doc: ctx.doc, hostEl: ctx.hostEl, message, onUndo: undoThis(ctx) });
  } catch (err) {
    ctx.setStatus(`That was not changed. ${err.message}`);
  }
  painter.isBusy = false;
}

export function togglePainter(ctx, { style }) {
  const { doc, ui, local, hostEl } = ctx;
  if (local.painter) {
    const isTwice = !local.painter.stays && Date.now() - local.painter.since < TWICE_MS;
    if (!isTwice) return stop(ctx);
    local.painter.stays = true;
    return void ctx.setStatus('Press each item that should look the same. Esc stops.');
  }
  const press = (ev) => {
    const el = ev.target?.closest?.(ITEM);
    ev.preventDefault?.();
    ev.stopPropagation?.();
    if (ev.type === 'click' && el && !el.classList.contains('is-root')) void paint(ctx, el);
  };
  const key = (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    stop(ctx);
  };
  const kinds = ['pointerdown', 'mousedown', 'click', 'dblclick'];
  for (const kind of kinds) ui.treeHost.addEventListener(kind, press, true);
  doc.addEventListener?.('keydown', key, true);
  const end = () => {
    for (const kind of kinds) ui.treeHost.removeEventListener(kind, press, true);
    doc.removeEventListener?.('keydown', key, true);
  };
  local.painter = { style, since: Date.now(), stays: false, isBusy: false, end };
  hostEl.classList.add('is-painting');
  ctx.setStatus('Press the item that should look the same. Esc stops.');
  ctx.drawItemBar();
}
