// Waterfall chart (#3840): shows step-by-step increases and decreases leading to a final total, with a legend and table.

import { untitled } from './common-words.js';
import { isCurrencyFromItem, isEmptyValue, isNumberKind } from './field-values.js';
import { mixedCurrencyBanner, scopeToPrimaryCurrency } from './money-groups.js';
import { rawOf } from './note-fields-data.js';
import { groupsOf } from './note-groups.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { totalOf } from './note-totals.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteWaterfall', {
  groupBy: 'Steps by',
  eachItem: 'Each item',
  needAmount: 'A waterfall chart needs amounts that add up, such as a cost. Percentages do not.',
  short: 'There is no waterfall chart, because not all items are loaded.',
  empty: 'There are no amounts to show in the waterfall.',
  left: {
    one: '{count} item has no amount, and is not in the waterfall.',
    other: '{count} items have no amount, and is not in the waterfall.',
  },
  picture: '{name} waterfall',
  pictureBy: '{name} waterfall by {group}',
  caption: '{name} step-by-step',
  captionBy: '{name} step-by-step by {group}',
  stepCol: 'Step',
  changeCol: 'Change',
  balanceCol: 'Balance',
  total: 'Total',
  dash: '—',
  legendPlus: '+ Increase',
  legendMinus: '− Decrease',
  legendTotal: '= Total',
  signPlus: '+',
  signMinus: '−',
  signTotal: '=',
  stepTitle: '{label}: {change} (balance {balance})',
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const GROUPED = ['choice', 'yesno', 'text'];

let chartSeq = 0;

function svgEl(doc, tag, attrs = {}) {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
}

function saysOnly(doc, text) {
  const wrap = mk(doc, 'div', 'tk-chart');
  wrap.append(mk(doc, 'p', 'tk-chart-none', text));
  return wrap;
}

function formatAmount(value, currency) {
  return currency ? region().money(value, currency) : region().number(value);
}

function makePattern(doc, id, kind) {
  const pat = svgEl(doc, 'pattern', {
    id,
    patternUnits: 'userSpaceOnUse',
    width: 8,
    height: 8,
    ...(kind === 'minus' ? { patternTransform: 'rotate(45)' } : {}),
  });
  if (kind === 'plus') {
    pat.append(svgEl(doc, 'rect', { width: 8, height: 8, fill: 'var(--tk-ok)' }));
  } else if (kind === 'minus') {
    pat.append(
      svgEl(doc, 'rect', { width: 8, height: 8, fill: 'var(--tk-card)' }),
      svgEl(doc, 'rect', { width: 8, height: 4, fill: 'var(--tk-risk)' }),
    );
  } else {
    pat.append(
      svgEl(doc, 'rect', { width: 8, height: 8, fill: 'var(--tk-card)' }),
      svgEl(doc, 'rect', { width: 8, height: 5, fill: 'var(--tk-brand)' }),
    );
  }
  return pat;
}

function buildRunningSteps(steps, currency) {
  let running = 0;
  return (steps ?? []).map((step) => {
    const val = Number(step.value ?? 0);
    if (step.isTotal) {
      const end = step.value === undefined ? running : val;
      running = end;
      return {
        label: step.label,
        isTotal: true,
        kind: 'total',
        start: 0,
        end,
        sign: say('signTotal'),
        changeText: say('dash'),
        balanceText: step.text ?? formatAmount(end, currency),
      };
    }
    const start = running;
    const end = running + val;
    running = end;
    const kind = val >= 0 ? 'plus' : 'minus';
    const sign = val > 0 ? say('signPlus') : val < 0 ? say('signMinus') : '';
    return {
      label: step.label,
      isTotal: false,
      kind,
      start,
      end,
      sign,
      changeText: step.text ?? formatAmount(val, currency),
      balanceText: formatAmount(end, currency),
    };
  });
}

function trimLabel(text, maxChars) {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

/** Renders a waterfall SVG with increase/decrease/total patterns, connector lines, legend, and summary table. */
export function renderWaterfallChart(doc, { label, caption, steps, currency = '' }) {
  const wrap = mk(doc, 'div', 'tk-wf');
  const rows = buildRunningSteps(steps, currency);
  if (rows.length === 0) {
    wrap.append(mk(doc, 'p', 'tk-chart-none', say('empty')));
    return wrap;
  }

  const safeLabel = String(label || '').trim() || say('picture', { name: say('total') });
  const safeCaption = String(caption || '').trim() || safeLabel;
  const seq = ++chartSeq;
  const patIds = {
    plus: `tk-wf-${seq}-plus`,
    minus: `tk-wf-${seq}-minus`,
    total: `tk-wf-${seq}-total`,
  };
  const tones = { plus: 'var(--tk-ok)', minus: 'var(--tk-risk)', total: 'var(--tk-brand)' };

  const svg = svgEl(doc, 'svg', {
    class: 'tk-wf-svg',
    viewBox: '0 0 520 220',
    role: 'img',
    'aria-label': safeLabel,
  });
  const titleEl = svgEl(doc, 'title');
  titleEl.textContent = safeLabel;
  const defs = svgEl(doc, 'defs');
  for (const kind of ['plus', 'minus', 'total']) defs.append(makePattern(doc, patIds[kind], kind));
  svg.append(titleEl, defs);

  const values = [0, ...rows.flatMap((row) => [row.start, row.end])];
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = maxVal - minVal || 1;
  const [plotLeft, plotTop, plotW, plotH] = [16, 24, 488, 152];
  const yOf = (v) => plotTop + ((maxVal - v) / range) * plotH;

  svg.append(
    svgEl(doc, 'line', {
      class: 'tk-wf-zero',
      x1: plotLeft,
      x2: plotLeft + plotW,
      y1: yOf(0).toFixed(2),
      y2: yOf(0).toFixed(2),
      stroke: 'var(--tk-border)',
      'stroke-width': 1,
    }),
  );

  const slotW = plotW / rows.length;
  const barW = Math.min(48, slotW * 0.62);
  const maxChars = Math.max(4, Math.floor(slotW / 7));

  const table = mk(doc, 'table', 'tk-t tk-wf-table');
  const cap = mk(doc, 'caption', '', safeCaption);
  const thead = mk(doc, 'thead');
  const headRow = mk(doc, 'tr');
  const thStep = mk(doc, 'th', '', say('stepCol'));
  thStep.setAttribute('scope', 'col');
  const thChange = mk(doc, 'th', 'is-number', say('changeCol'));
  thChange.setAttribute('scope', 'col');
  const thBalance = mk(doc, 'th', 'is-number', say('balanceCol'));
  thBalance.setAttribute('scope', 'col');
  headRow.append(thStep, thChange, thBalance);
  thead.append(headRow);
  const tbody = mk(doc, 'tbody');

  for (const [i, row] of rows.entries()) {
    const barX = plotLeft + i * slotW + (slotW - barW) / 2;
    const centerX = barX + barW / 2;
    const yStart = yOf(row.start);
    const yEnd = yOf(row.end);
    const topY = Math.min(yStart, yEnd);
    const barH = Math.max(2, Math.abs(yEnd - yStart));

    if (i > 0 && !row.isTotal) {
      const prevBarX = plotLeft + (i - 1) * slotW + (slotW - barW) / 2;
      const prevY = yOf(rows[i - 1].end).toFixed(2);
      svg.append(
        svgEl(doc, 'line', {
          class: 'tk-wf-connector',
          x1: (prevBarX + barW).toFixed(2),
          x2: barX.toFixed(2),
          y1: prevY,
          y2: prevY,
          stroke: 'var(--tk-muted)',
          'stroke-dasharray': '3 3',
          'stroke-width': 1,
        }),
      );
    }

    const rect = svgEl(doc, 'rect', {
      x: barX.toFixed(2),
      y: topY.toFixed(2),
      width: barW.toFixed(2),
      height: barH.toFixed(2),
      rx: 3,
      fill: `url(#${patIds[row.kind]})`,
      stroke: tones[row.kind],
      'stroke-width': 1,
    });
    const rectTitle = svgEl(doc, 'title');
    rectTitle.textContent = say('stepTitle', {
      label: row.label,
      change: row.isTotal ? row.balanceText : row.changeText,
      balance: row.balanceText,
    });
    rect.append(rectTitle);
    svg.append(rect);

    if (row.sign) {
      const signEl = svgEl(doc, 'text', {
        class: 'tk-wf-sign',
        x: centerX.toFixed(2),
        y: Math.max(12, topY - 5).toFixed(2),
        'text-anchor': 'middle',
        fill: 'var(--tk-ink)',
      });
      signEl.textContent = row.sign;
      svg.append(signEl);
    }

    const lblEl = svgEl(doc, 'text', {
      class: 'tk-wf-step-label',
      x: centerX.toFixed(2),
      y: 198,
      'text-anchor': 'middle',
      fill: 'var(--tk-muted)',
    });
    lblEl.textContent = trimLabel(row.label, maxChars);
    svg.append(lblEl);

    const tr = mk(doc, 'tr', row.isTotal ? 'is-total' : '');
    const th = mk(doc, 'th', '', row.label);
    th.setAttribute('scope', 'row');
    th.dir = 'auto';
    tr.append(
      th,
      mk(doc, 'td', 'tk-t-cell is-number', row.changeText),
      mk(doc, 'td', 'tk-t-cell is-number', row.balanceText),
    );
    tbody.append(tr);
  }
  table.append(cap, thead, tbody);

  const legend = mk(doc, 'ul', 'tk-wf-legend');
  for (const [kind, key] of [
    ['plus', 'legendPlus'],
    ['minus', 'legendMinus'],
    ['total', 'legendTotal'],
  ]) {
    const li = mk(doc, 'li', 'tk-wf-legend-item');
    const swatch = svgEl(doc, 'svg', { 'aria-hidden': 'true', class: 'tk-wf-swatch', viewBox: '0 0 16 16' });
    swatch.append(
      svgEl(doc, 'rect', {
        x: 0,
        y: 0,
        width: 16,
        height: 16,
        rx: 3,
        fill: `url(#${patIds[kind]})`,
        stroke: tones[kind],
        'stroke-width': 1,
      }),
    );
    li.append(swatch, mk(doc, 'span', '', say(key)));
    legend.append(li);
  }

  wrap.append(svg, legend, table);
  return wrap;
}

/** Draws the waterfall chart of `nodes` by `field`, either per item or grouped by `measures.wfBy`. */
export function waterfallFor(doc, { nodes, field, fields, measures, isCut }) {
  if (isCut) return saysOnly(doc, say('short'));
  if (!field || !isNumberKind(field.kind) || field.kind === 'percent') return saysOnly(doc, say('needAmount'));

  const scoped = scopeToPrimaryCurrency(field, nodes ?? [], { hasValue: (n, f) => !isEmptyValue(rawOf(n, f)) });
  const activeField =
    isCurrencyFromItem(field) && scoped.active
      ? { ...field, settings: { ...field.settings, currency: scoped.active } }
      : field;
  const sum = (of) => totalOf(activeField, 'sum', of);
  const grouped = (fields ?? []).filter(({ kind }) => GROUPED.includes(kind));
  const groupField = measures?.wfBy ? (grouped.find((f) => f.id === measures.wfBy) ?? null) : null;

  const valued = scoped.nodes.filter((node) => sum([node]).size !== undefined);
  const left = scoped.nodes.length - valued.length;

  const steps = groupField
    ? groupsOf({ field: groupField, part: null }, valued)
        .map((group) => {
          const res = sum(group.nodes);
          return res.size === undefined ? null : { label: group.name, value: res.size, text: res.text };
        })
        .filter(Boolean)
    : valued.map((node) => {
        const res = sum([node]);
        return { label: node.title || untitled(), value: res.size, text: res.text };
      });

  const wrap = mk(doc, 'div', 'tk-chart');
  if (scoped.warning) wrap.append(mixedCurrencyBanner(doc, scoped.warning));
  wrap.append(mk(doc, 'p', 'tk-chart-name', field.name));

  if (steps.length > 0) {
    const totalRes = sum(valued);
    steps.push({ label: say('total'), value: totalRes.size ?? 0, text: totalRes.text, isTotal: true });
    const currency = activeField.kind === 'money' ? activeField.settings?.currency || '' : '';
    const label = groupField
      ? say('pictureBy', { name: field.name, group: groupField.name })
      : say('picture', { name: field.name });
    const caption = groupField
      ? say('captionBy', { name: field.name, group: groupField.name })
      : say('caption', { name: field.name });
    wrap.append(renderWaterfallChart(doc, { label, caption, steps, currency }));
  } else if (left === 0) {
    wrap.append(mk(doc, 'p', 'tk-chart-none', say('empty')));
  }

  if (left > 0) wrap.append(mk(doc, 'p', 'tk-chart-none', say('left', { count: left })));
  return wrap;
}

/** Picker rows to choose whether waterfall steps go by each item or by a grouped field. */
export function waterfallRows(doc, body, { measures, fields, set }) {
  const all = (fields ?? []).filter(({ kind }) => GROUPED.includes(kind));
  const current = measures?.wfBy ? (all.find((field) => field.id === measures.wfBy) ?? null) : null;
  body.append(menuHeading(doc, say('groupBy')));
  body.append(
    menuRow(doc, {
      key: 'wf-each',
      label: say('eachItem'),
      checked: !current,
      run: () => void set({ wfBy: null }),
    }),
  );
  for (const field of all) {
    body.append(
      menuRow(doc, {
        key: `wf-${field.id}`,
        label: field.name,
        checked: field === current,
        run: () => void set({ wfBy: field.id }),
      }),
    );
  }
}
