// The one button that pauses all that moves by itself in a note (#3402). It is there only while something does. It starts
// paused when the device asks for less movement.

import { moversIn } from './ink-motion.js';
import { barButton, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('motion', {
  pause: 'Pause what moves',
  play: 'Play what moves',
});

const isCalm = ({ doc }) => Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
/** The lines of a note are drawn a moment after its screen. */
const SOON = 60;

function show(ctx) {
  const { doc, local, ui } = ctx;
  local.isStill ??= isCalm(ctx);
  ui.middle.classList.toggle('is-in-motion', !local.isStill);
  ui.motionHost.hidden = moversIn(ui.stageBody).length === 0;
  // The command palette offers the button that is there, so without anything that moves there is none.
  if (ui.motionHost.hidden) return void (ui.motionHost.textContent = '');
  const key = local.isStill ? 'play' : 'pause';
  const had = ui.motionHost.querySelector?.('[data-k="motion"]');
  if (had?.dataset.does === key && had.title === say(key)) return;
  const run = () => {
    local.isStill = !local.isStill;
    show(ctx);
    // What moves begins anew, so a timeline has to hold it again.
    ctx.timeline?.paint?.();
    ui.motionHost.querySelector('[data-k="motion"]')?.focus();
  };
  const button = barButton(doc, { key: 'motion', label: say(key), iconName: key, run });
  button.dataset.does = key;
  ui.motionHost.textContent = '';
  ui.motionHost.append(button);
}

export function bindMotion(ctx) {
  const { doc, ui } = ctx;
  ui.motionHost = mk(doc, 'div', 'tk-note-still');
  ui.motionHost.hidden = true;
  ui.middle.append(ui.motionHost);
  let soon = null;
  ctx.lookForMotion = () => {
    clearTimeout(soon);
    soon = setTimeout(() => show(ctx), SOON);
    soon.unref?.();
  };
}
