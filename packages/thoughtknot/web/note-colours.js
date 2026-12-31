// Shows the colour rules of a note on its items (#3346). A colour always comes with its own mark, so it never stands alone.

import { isShownInWords, placeAround } from './note-embed-line.js';
import { ownBody } from './note-lanes.js';
import { coloursOf, itemsIn } from './note-options.js';
import { CHECKED, NAME, kindOf, needs, ruleWords, shadesOf, testOf } from './note-rules.js';
import { mk } from './note-screen-menus.js';
import { showLooks } from './note-theme.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteColours', {
  filtered: 'Filtered: {left} of {all}',
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  marked: '{colour}: {rule}',
});

/** Each colour with its mark. */
export const COLOURS = Object.freeze({ red: '▲', yellow: '◆', green: '●', blue: '■' });
export const colourName = (colour) => say(colour);

/** What a rule can colour, besides the field: the words it looks for are only there in a rule about words. */
export const canMarkWords = (rule) =>
  kindOf(rule.field, rule.part) === 'text' && needs(rule) > 0 && rule.op !== 'hasnot' && rule.field !== CHECKED;

/** Tells which rules hold for an item of this note, or null when the note has none. */
export function hitsFor(ctx, id) {
  const nodes = itemsIn(ctx, id);
  const rules = coloursOf(ctx, id).map((rule) => ({
    rule,
    test: testOf(rule, nodes),
    shade: rule.op === 'shade' ? shadesOf(rule, nodes) : () => 1,
  }));
  const ready = rules.filter(({ rule, test }) => test && Object.hasOwn(COLOURS, rule.colour));
  if (ready.length === 0) return null;
  return (node) =>
    ready
      .filter(({ test }) => test(node))
      .map(({ rule, shade }) => ({
        rule,
        on: rule.on === 'words' && !canMarkWords(rule) ? 'field' : rule.on,
        strength: shade(node),
      }));
}

function markOf(doc, { rule }) {
  const mark = mk(doc, 'span', 'tk-r-mark', COLOURS[rule.colour]);
  const words = say('marked', { colour: say(rule.colour), rule: ruleWords(rule) });
  mark.dataset.rule = rule.colour;
  mark.title = words;
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', words);
  return mark;
}

function tint(el, { rule, strength }) {
  el.classList.add('tk-r-tint');
  el.dataset.rule = rule.colour;
  el.style.setProperty?.('--strength', String(Math.round((0.2 + 0.8 * strength) * 100) / 100));
}

/** Colours the words that a rule looks for, wherever they are in this text. The text itself stays the same. */
function tintWords(doc, el, hit) {
  // An earlier rule has split it, so this one goes on in each part.
  if (el.children.length > 0) {
    for (const part of [...el.children]) tintWords(doc, part, hit);
    return;
  }
  const text = el.textContent;
  const want = hit.rule.value.trim().toLowerCase();
  // Some letters change length in lower case, and then the places would be wrong.
  const low = text.toLowerCase();
  if (low.length !== text.length || !low.includes(want)) return;
  el.textContent = '';
  let from = 0;
  for (let at = low.indexOf(want); at >= 0; at = low.indexOf(want, from)) {
    if (at > from) el.append(mk(doc, 'span', '', text.slice(from, at)));
    const word = mk(doc, 'span', '', text.slice(at, at + want.length));
    tint(word, hit);
    el.append(word);
    from = at + want.length;
  }
  if (from < text.length) el.append(mk(doc, 'span', '', text.slice(from)));
}

/** Puts one hit on the element that shows its value. The mark goes before `text`, never in it, because it can be edited. */
function putOn(doc, box, text, hit) {
  if (hit.on === 'words') tintWords(doc, text, hit);
  else tint(box, hit);
  text.before(markOf(doc, hit));
}

/** For a cell of the table. `isFirst` is the cell that also stands for the whole row. */
export function colourCell(doc, { td, col, isFirst, hits, isLost }, text) {
  for (const hit of hits) {
    if (hit.on !== 'row' && hit.rule.field.id === col.id) putOn(doc, td, text, hit);
    else if (hit.on === 'row' && isFirst) text.before(markOf(doc, hit));
    // A field without a column shows its colour on the name.
    else if (isFirst && isLost(hit.rule.field)) putOn(doc, td, text, { ...hit, on: 'field' });
  }
}

export function colourRow(tr, hits) {
  const last = hits.findLast((hit) => hit.on === 'row');
  if (last) tint(tr, last);
}

/** Puts the text of an element in one of its own, so that marks can stand beside it. */
function wrapText(doc, el) {
  const words = mk(doc, 'span', '', el.textContent);
  el.textContent = '';
  el.append(words);
  return words;
}

/** Colours one item, drawn as a card, for the rules that hold for it. */
export function colourItem(doc, el, hits) {
  const isOwn = (one) => one.closest('[data-node-id]') === el;
  const find = (selector) => [...el.querySelectorAll(selector)].find(isOwn);
  const title = find('.tk-element-title, .tk-container-title');
  if (!title) return;
  const rows = [...el.querySelectorAll('.tk-mm-field-row')].filter(isOwn);
  const wrapped = new Map();
  for (const hit of hits) {
    const { field } = hit.rule;
    const row = rows.find((one) => one.querySelector('.tk-mm-field-key')?.textContent === field.name);
    const value = field !== NAME && row?.querySelector('.tk-mm-field-val');
    if (hit.on !== 'row' && field === NAME) putOn(doc, title, title, hit);
    else if (hit.on !== 'row' && value) {
      if (!wrapped.has(value)) wrapped.set(value, wrapText(doc, value));
      if (hit.on === 'words') tintWords(doc, wrapped.get(value), hit);
      else tint(row, hit);
      value.prepend(markOf(doc, hit));
    } else {
      // A field that is not on the card, such as whether it is checked, colours the card.
      tint(el, hit);
      title.before(markOf(doc, hit));
    }
  }
}

/** Gives what is drawn its look and its colours, and says in each note inside this one when its own filter leaves something out. */
export function showRules(ctx) {
  const { doc, ui, local } = ctx;
  showLooks(ctx);
  if (local.itemsIn.size === 0) return;
  const byId = new Map(local.nodes.map((n) => [n.id, n]));
  const byNote = new Map();
  for (const el of ui.treeHost.querySelectorAll?.('[data-node-id]') ?? []) {
    const id = el.dataset.nodeId;
    const count = local.itemsIn.get(id);
    const body = count?.left !== undefined && id !== local.activeContainerId && !isShownInWords(el) && ownBody(el);
    if (body) body.before(mk(doc, 'p', 'tk-r-left', say('filtered', { left: count.left, all: count.nodes.length })));
    const holder = el.parentElement?.closest('[data-node-id]')?.dataset.nodeId;
    if (el.tagName === 'TR' || isShownInWords(el) || !holder || !byId.has(id)) continue;
    // What shows a note in the words has coloured its own.
    if (placeAround(el, holder)) continue;
    if (!byNote.has(holder)) byNote.set(holder, hitsFor(ctx, holder));
    const hits = byNote.get(holder)?.(byId.get(id)) ?? [];
    if (hits.length > 0) colourItem(doc, el, hits);
  }
}
