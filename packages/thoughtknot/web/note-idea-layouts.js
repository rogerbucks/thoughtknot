// What Cycle, Cause and effect and Overlap add to a note once its items are drawn (#3646). Items, headings and lanes are
// the ones that every layout has, and the styles put them in a ring, along a line or in shapes.

import { untitled } from './common-words.js';
import { isShownInWords } from './note-embed-line.js';
import { numberItems } from './note-box-layouts.js';
import { ownBody, slotsOf } from './note-lanes.js';
import { groupedBy, groupsIn } from './note-options.js';
import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-idea-layouts', {
  again: '{count} steps, then again from 1',
  effect: 'What leads to {name}',
  choose: 'To see what overlaps, choose two or three tags under Layout.',
});

/** A ring needs a few items, and with more than these they would touch. */
const RING = Object.freeze({ least: 3, most: 12, mostNarrow: 8 });
/** How wide a ring gets, from its middle, and how high, in pixels at the usual size of text. */
const reach = (count) => ({ wide: 300 + count * 12, high: Math.max(150, count * 30) });

/** Something of the app between the items. Like a lane without items, for what looks through these. */
function extra(doc, cls, text) {
  const el = mk(doc, 'span', cls, text);
  el.dataset.lane = 'extra';
  if (text === undefined) el.setAttribute('aria-hidden', 'true');
  // These are words of the app, and the note can be read the other way.
  else el.dir = 'auto';
  return el;
}

const setAll = ({ style }, values) => {
  for (const [name, value] of Object.entries(values)) style.setProperty?.(name, String(value));
};
const isShut = (slot) => slot.classList.contains('is-mini') || slot.children[0]?.classList.contains('is-folded');

function dressCycle({ doc }, body) {
  numberItems(doc, body);
  const slots = slotsOf(body).filter((el) => el.classList?.contains('tk-slot'));
  const count = slots.length;
  if (count < 2) return;
  body.append(extra(doc, 'tk-cycle-again', say('again', { count: region().number(count) })));
  // One that is open would cover the others, so then they stand one after the other.
  if (count < RING.least || count > RING.most || !slots.every(isShut)) return;
  const { wide, high } = reach(count);
  body.classList.add('is-ring');
  body.classList.toggle('is-many', count > RING.mostNarrow);
  setAll(body, { '--tk-reach': wide, '--tk-high': high });
  const at = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / count;
  const put = (el, angle) => setAll(el, { '--tk-cos': Math.cos(angle).toFixed(4), '--tk-sin': Math.sin(angle).toFixed(4) }); // prettier-ignore
  for (const [i, slot] of slots.entries()) {
    put(slot, at(i));
    const angle = at(i + 0.5);
    const arrow = extra(doc, 'tk-cycle-arrow');
    put(arrow, angle);
    const turn = Math.atan2(high * Math.cos(angle), -wide * Math.sin(angle));
    setAll(arrow, { '--tk-turn': `${turn.toFixed(4)}rad` });
    body.append(arrow);
  }
}

/** The groups stand by twos, one above the line and one below it. */
function dressCauses(ctx, body, id) {
  const { doc, local } = ctx;
  const lanes = [...body.children].filter(
    (el) => el.classList.contains('tk-lane') && !el.classList.contains('is-rest'),
  );
  const pairs = Math.max(1, Math.ceil(lanes.length / 2));
  body.classList.toggle('is-large', pairs > 4);
  setAll(body, { '--tk-cols': pairs });
  for (const [i, lane] of lanes.entries()) {
    lane.classList.add(i % 2 === 0 ? 'is-above' : 'is-below');
    setAll(lane, { '--tk-column': Math.floor(i / 2) + 1 });
  }
  const { title } = local.nodes.find((node) => node.id === id) ?? {};
  body.insertBefore(extra(doc, 'tk-effect', say('effect', { name: title || untitled() })), body.firstChild);
  body.append(extra(doc, 'tk-spine'));
}

function dressOverlap(ctx, body, id) {
  const { doc } = ctx;
  const { tags } = groupedBy(ctx, id);
  body.dataset.set = String(tags.length);
  if (tags.length < 2) return void body.parentElement.insertBefore(mk(doc, 'p', 'tk-read-bar', say('choose')), body);
  for (const i of tags.keys()) {
    const shape = extra(doc, 'tk-shape');
    shape.dataset.shape = String(i);
    body.insertBefore(shape, body.firstChild);
  }
}

const DRESS = Object.freeze({ cycle: dressCycle, fishbone: dressCauses, overlap: dressOverlap });

/** Adds what belongs to these layouts, in every note on the screen that shows as one. */
export function showIdeaLayouts(ctx) {
  for (const [mode, dress] of Object.entries(DRESS))
    for (const frame of ctx.ui.treeHost.querySelectorAll?.(`.layout-${mode}`) ?? []) {
      const { nodeId: id } = frame.dataset;
      const body = ownBody(frame);
      if (!body || isShownInWords(frame) || frame.classList.contains('is-folded')) continue;
      if (mode !== 'cycle' && !groupsIn(ctx, id)) continue;
      dress(ctx, body, id);
    }
}
