// Stacked bar chart (#3840): breaks an amount down into one horizontal bar of parts by a grouped field, with a legend
// and a table that say the same in words.

import { isCurrencyFromItem, isEmptyValue, isNumberKind } from './field-values.js';
import { mixedCurrencyBanner, scopeToPrimaryCurrency } from './money-groups.js';
import { rawOf } from './note-fields-data.js';
import { groupsOf } from './note-groups.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { totalOf } from './note-totals.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteStacked', {
  groupBy: 'Stack by',
  needGroup: 'A stacked bar needs a field with groups, such as a status or a type. Add one to the items.',
  needAmount: 'A stacked bar needs amounts that add up, such as a cost. Percentages do not.',
  short: 'There is no stacked bar, because not all items are loaded.',
  empty: 'There are no amounts above zero to stack.',
  left: {
    one: '{count} item has no amount above zero, and is not in the stacked bar.',
    other: '{count} items have no amount above zero, and is not in the stacked bar.',
  },
  picture: '{name} stacked by {group}',
  caption: '{name} by {group}',
  categoryCol: 'Category',
  amountCol: 'Amount',
  shareCol: 'Share',
  total: 'Total',
  segment: '{label}: {amount} ({share})',
  shareInParens: '({share})',
  negativeNote: 'Not in bar (net credit or negative): {items}',
  negativeCaption: 'Excluded negative or credit categories',
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const GROUPED = ['choice', 'yesno', 'text'];
const TONES = [
  'var(--tk-brand)',
  'var(--tk-sys)',
  'var(--tk-ok)',
  'var(--tk-warn)',
  'var(--tk-risk)',
  'var(--tk-line)',
];

let chartSeq = 0;

function svgEl(doc, tag, attrs = {}) {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
}

function makePattern(doc, id, index) {
  const tone = TONES[index % TONES.length];
  const kind = Math.floor(index / TONES.length) % 5;
  const attrs = { id, patternUnits: 'userSpaceOnUse', width: 8, height: 8 };
  if (kind === 1) attrs.patternTransform = 'rotate(45)';
  if (kind === 2) attrs.patternTransform = 'rotate(-45)';
  const pat = svgEl(doc, 'pattern', attrs);
  if (kind === 0) {
    pat.append(svgEl(doc, 'rect', { width: 8, height: 8, fill: tone }));
    return pat;
  }
  pat.append(svgEl(doc, 'rect', { width: 8, height: 8, fill: 'var(--tk-card)' }));
  if (kind === 1 || kind === 2 || kind === 3) {
    pat.append(svgEl(doc, 'rect', { width: 8, height: 4, fill: tone }));
  } else {
    pat.append(svgEl(doc, 'circle', { cx: 4, cy: 4, r: 2.2, fill: tone }));
  }
  return pat;
}

function groupFieldOf(measures, fields) {
  const all = (fields ?? []).filter(({ kind }) => GROUPED.includes(kind));
  const chosen = measures?.stackBy ? all.find((field) => field.id === measures.stackBy) : null;
  return chosen ?? all.find(({ kind }) => kind === 'choice') ?? all[0] ?? null;
}

function saysOnly(doc, text) {
  const wrap = mk(doc, 'div', 'tk-chart');
  wrap.append(mk(doc, 'p', 'tk-chart-none', text));
  return wrap;
}

function formatAmount(value, currency) {
  return currency ? region().money(value, currency) : region().number(value);
}

/** Renders a stacked bar SVG with unique accessible patterns, a legend list, and a semantic summary table. */
export function renderStackedChart(
  doc,
  { label, caption, categories, negativeCategories = [], totalText = null, currency = '' },
) {
  const wrap = mk(doc, 'div', 'tk-stacked');
  const allCats = categories ?? [];
  const items = allCats.filter((cat) => Number(cat.total) > 0);
  const negs = negativeCategories.length > 0 ? negativeCategories : allCats.filter((cat) => Number(cat.total) < 0);
  const appendNegatives = () => {
    if (negs.length === 0) return;
    const list = negs.map((c) => `${c.label}: ${c.text ?? formatAmount(Number(c.total), currency)}`).join(', ');
    wrap.append(mk(doc, 'p', 'tk-chart-none tk-stacked-negatives', say('negativeNote', { items: list })));
    const negTable = mk(doc, 'table', 'tk-t tk-stacked-negatives-table');
    negTable.append(mk(doc, 'caption', '', say('negativeCaption')));
    const negHead = negTable.appendChild(mk(doc, 'thead')).appendChild(mk(doc, 'tr'));
    const thCat = mk(doc, 'th', '', say('categoryCol'));
    thCat.setAttribute('scope', 'col');
    const thAmt = mk(doc, 'th', 'is-number', say('amountCol'));
    thAmt.setAttribute('scope', 'col');
    negHead.append(thCat, thAmt);
    const negBody = negTable.appendChild(mk(doc, 'tbody'));
    for (const c of negs) {
      const tr = negBody.appendChild(mk(doc, 'tr'));
      const th = mk(doc, 'th', '', c.label);
      th.setAttribute('scope', 'row');
      th.dir = 'auto';
      tr.append(th, mk(doc, 'td', 'tk-t-cell is-number', c.text ?? formatAmount(Number(c.total), currency)));
    }
    wrap.append(negTable);
  };
  if (items.length === 0) {
    wrap.append(mk(doc, 'p', 'tk-chart-none', say('empty')));
    appendNegatives();
    return wrap;
  }
  const safeLabel = String(label || '').trim() || say('total');
  const safeCaption = String(caption || '').trim() || safeLabel;
  const seq = ++chartSeq;
  const grandTotal = items.reduce((sum, cat) => sum + Number(cat.total), 0) || 1;
  const shareOf = (val) => region().percentOf100(String(Math.round((val / grandTotal) * 100)));

  const svg = svgEl(doc, 'svg', {
    class: 'tk-stacked-svg',
    viewBox: '0 0 400 44',
    role: 'img',
    'aria-label': safeLabel,
  });
  const titleEl = svgEl(doc, 'title');
  titleEl.textContent = safeLabel;
  const defs = svgEl(doc, 'defs');
  svg.append(titleEl, defs);

  const legend = mk(doc, 'ul', 'tk-stacked-legend');
  const table = mk(doc, 'table', 'tk-t tk-stacked-table');
  const cap = mk(doc, 'caption', '', safeCaption);
  const thead = mk(doc, 'thead');
  const headRow = mk(doc, 'tr');
  const thCat = mk(doc, 'th', '', say('categoryCol'));
  thCat.setAttribute('scope', 'col');
  const thAmt = mk(doc, 'th', 'is-number', say('amountCol'));
  thAmt.setAttribute('scope', 'col');
  const thShare = mk(doc, 'th', 'is-number', say('shareCol'));
  thShare.setAttribute('scope', 'col');
  headRow.append(thCat, thAmt, thShare);
  thead.append(headRow);
  const tbody = mk(doc, 'tbody');

  let x = 0;
  for (const [i, cat] of items.entries()) {
    const val = Number(cat.total);
    const patId = `tk-stacked-${seq}-${i}`;
    defs.append(makePattern(doc, patId, i));
    const width = i === items.length - 1 ? Math.max(0, 400 - x) : (val / grandTotal) * 400;
    const amountText = cat.text ?? formatAmount(val, currency);
    const shareText = shareOf(val);

    const rect = svgEl(doc, 'rect', {
      x: x.toFixed(2),
      y: 6,
      width: Math.max(1, width).toFixed(2),
      height: 32,
      fill: `url(#${patId})`,
      stroke: 'var(--tk-card)',
      'stroke-width': 1,
    });
    const segTitle = svgEl(doc, 'title');
    segTitle.textContent = say('segment', { label: cat.label, amount: amountText, share: shareText });
    rect.append(segTitle);
    svg.append(rect);
    x += width;

    const li = mk(doc, 'li', 'tk-stacked-legend-item');
    const swatch = svgEl(doc, 'svg', { 'aria-hidden': 'true', class: 'tk-stacked-swatch', viewBox: '0 0 16 16' });
    swatch.append(svgEl(doc, 'rect', { x: 0, y: 0, width: 16, height: 16, rx: 3, fill: `url(#${patId})` }));
    const lbl = mk(doc, 'span', 'tk-stacked-legend-label', cat.label);
    lbl.dir = 'auto';
    li.append(
      swatch,
      lbl,
      mk(doc, 'span', 'tk-stacked-legend-amount', amountText),
      mk(doc, 'span', 'tk-stacked-legend-share', say('shareInParens', { share: shareText })),
    );
    legend.append(li);

    const row = mk(doc, 'tr');
    const th = mk(doc, 'th', '', cat.label);
    th.setAttribute('scope', 'row');
    th.dir = 'auto';
    row.append(th, mk(doc, 'td', 'tk-t-cell is-number', amountText), mk(doc, 'td', 'tk-t-cell is-number', shareText));
    tbody.append(row);
  }

  const tfoot = mk(doc, 'tfoot');
  const footRow = mk(doc, 'tr');
  const thTot = mk(doc, 'th', '', say('total'));
  thTot.setAttribute('scope', 'row');
  const resolvedTotal = totalText ?? formatAmount(grandTotal, currency);
  footRow.append(
    thTot,
    mk(doc, 'td', 'tk-t-cell is-number', resolvedTotal),
    mk(doc, 'td', 'tk-t-cell is-number', region().percentOf100('100')),
  );
  tfoot.append(footRow);
  table.append(cap, thead, tbody, tfoot);

  wrap.append(svg, legend, table);
  appendNegatives();
  return wrap;
}

/** Draws the stacked bar chart of `nodes` by `field`, grouped by `measures.stackBy` or the first grouped field. */
export function stackedFor(doc, { nodes, field, fields, measures, isCut }) {
  if (isCut) return saysOnly(doc, say('short'));
  if (!field || !isNumberKind(field.kind) || field.kind === 'percent') return saysOnly(doc, say('needAmount'));
  const groupField = groupFieldOf(measures, fields);
  if (!groupField) return saysOnly(doc, say('needGroup'));

  const scoped = scopeToPrimaryCurrency(field, nodes ?? [], { hasValue: (n, f) => !isEmptyValue(rawOf(n, f)) });
  const activeField =
    isCurrencyFromItem(field) && scoped.active
      ? { ...field, settings: { ...field.settings, currency: scoped.active } }
      : field;
  const sum = (of) => totalOf(activeField, 'sum', of);
  const sizeOf = (of) => sum(of).size ?? 0;
  const shown = scoped.nodes.filter((node) => sizeOf([node]) > 0);
  const left = scoped.nodes.length - shown.length;

  const wrap = mk(doc, 'div', 'tk-chart');
  if (scoped.warning) wrap.append(mixedCurrencyBanner(doc, scoped.warning));
  wrap.append(mk(doc, 'p', 'tk-chart-name', field.name));

  if (shown.length > 0) {
    const groups = groupsOf({ field: groupField, part: null }, shown);
    const categories = groups
      .map((group) => {
        const res = sum(group.nodes);
        return { label: group.name, total: res.size ?? 0, text: res.text };
      })
      .filter((cat) => cat.total > 0);
    const currency = activeField.kind === 'money' ? activeField.settings?.currency || '' : '';
    const totalText = sum(shown).text;
    const label = say('picture', { name: field.name, group: groupField.name });
    const caption = say('caption', { name: field.name, group: groupField.name });
    wrap.append(renderStackedChart(doc, { label, caption, categories, totalText, currency }));
  } else if (left === 0) {
    wrap.append(mk(doc, 'p', 'tk-chart-none', say('empty')));
  }

  if (left > 0) wrap.append(mk(doc, 'p', 'tk-chart-none', say('left', { count: left })));
  return wrap;
}

/** Picker rows to choose which grouped field stacks the bar. */
export function stackedRows(doc, body, { measures, fields, set }) {
  const all = (fields ?? []).filter(({ kind }) => GROUPED.includes(kind));
  if (all.length === 0) return void body.append(mk(doc, 'p', 'tk-nm-note', say('needGroup')));
  const current = groupFieldOf(measures, fields);
  body.append(menuHeading(doc, say('groupBy')));
  for (const field of all) {
    body.append(
      menuRow(doc, {
        key: `stacked-${field.id}`,
        label: field.name,
        checked: field === current,
        run: () => void set({ stackBy: field.id }),
      }),
    );
  }
}
