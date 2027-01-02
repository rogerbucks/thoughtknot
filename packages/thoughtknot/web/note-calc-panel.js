// "Show me why" proof panel for live finance calculations (*calc:*).

import { mixedCurrencyBanner } from './money-groups.js';
import { sanitizeMixedWarning } from './note-calc-parts.js';
import { menuHeading, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('calcPanel', {
  title: 'Show me why',
  noProof: 'No calculation breakdown is available yet.',
  totalLabel: 'Total: {amount}',
  presetBase: 'Base',
  presetStress: 'Stress (+15%)',
  presetLean: 'Lean (-15%)',
  presetCustom: 'Custom',
  presetMeta: '{preset} · Ongoing: {ongoing} · One-off: {oneOff}',
  trustSummary: 'Checked: {checked} · Not checked: {notChecked} · Total: {total}',
  tableCaption: 'Calculation proof rows',
  colItem: 'Item',
  colKind: 'Kind',
  colTrust: 'Trust',
  colAmount: 'Amount',
  checked: 'Checked',
  notChecked: 'Not checked',
  total: 'Total',
  blank: '—',
  beyondHorizonNote: 'Beyond 60 months ({count} excluded from months 0–59): {amount}',
});

const PRESET_KEYS = Object.freeze({
  base: 'presetBase',
  stress: 'presetStress',
  lean: 'presetLean',
  custom: 'presetCustom',
});

function cell(doc, tag, text, { scope = null, cls = '' } = {}) {
  const el = mk(doc, tag, cls, text);
  if (scope) el.setAttribute('scope', scope);
  return el;
}

function buildProofTable(doc, proof, r, cur) {
  const scroll = mk(doc, 'div', 'tk-t-scroll');
  const table = mk(doc, 'table', 'tk-t tk-calc-proof-table');
  table.append(mk(doc, 'caption', '', proof.title || say('tableCaption')));

  const thead = mk(doc, 'thead', '');
  const headRow = mk(doc, 'tr', '');
  headRow.append(
    cell(doc, 'th', say('colItem'), { scope: 'col' }),
    cell(doc, 'th', say('colKind'), { scope: 'col' }),
    cell(doc, 'th', say('colTrust'), { scope: 'col' }),
    cell(doc, 'th', say('colAmount'), { scope: 'col', cls: 'is-number' }),
  );
  thead.append(headRow);

  const tbody = mk(doc, 'tbody', '');
  for (const row of proof.rows ?? []) {
    const tr = mk(doc, 'tr', '');
    const isChecked = row.trust_status === 'official';
    const trustCell = mk(doc, 'td', '');
    trustCell.append(
      mk(
        doc,
        'span',
        `tk-calc-trust ${isChecked ? 'is-checked' : 'is-unchecked'}`,
        say(isChecked ? 'checked' : 'notChecked'),
      ),
    );
    tr.append(
      cell(doc, 'th', row.label || row.id || say('blank'), { scope: 'row' }),
      cell(doc, 'td', row.kind || row.category || say('blank')),
      trustCell,
      cell(doc, 'td', r.money(row.amount ?? 0, row.currency || cur), { cls: 'is-number' }),
    );
    tbody.append(tr);
  }

  const tfoot = mk(doc, 'tfoot', '');
  const footRow = mk(doc, 'tr', '');
  const totalHead = cell(doc, 'th', say('total'), { scope: 'row' });
  totalHead.colSpan = 3;
  footRow.append(totalHead, cell(doc, 'td', r.money(proof.total ?? 0, cur), { cls: 'is-number' }));
  tfoot.append(footRow);

  table.append(thead, tbody, tfoot);
  scroll.append(table);
  return scroll;
}

function fillCalcProof(ctx, proof) {
  const { doc, screen } = ctx;
  const body = screen.body['calc-why'];
  body.textContent = '';
  if (!proof) {
    body.append(mk(doc, 'p', 'tk-nm-note', say('noProof')));
    return;
  }
  const r = region();
  const cur = proof.currency || 'AUD';
  body.append(menuHeading(doc, proof.title || say('title')));
  body.append(mk(doc, 'p', 'tk-calc-proof-total', say('totalLabel', { amount: r.money(proof.total ?? 0, cur) })));
  const presetLabel = say(PRESET_KEYS[proof.preset] ?? 'presetCustom');
  body.append(
    mk(
      doc,
      'p',
      'tk-nm-note tk-calc-proof-meta',
      say('presetMeta', {
        preset: presetLabel,
        ongoing: r.percentOf100(String(proof.ongoing_pct ?? 100)),
        oneOff: r.percentOf100(String(proof.one_off_pct ?? 100)),
      }),
    ),
  );
  const ts = proof.trust_summary ?? { checked: 0, not_checked: 0, total: 0 };
  body.append(
    mk(
      doc,
      'p',
      'tk-nm-note tk-calc-proof-trust',
      say('trustSummary', {
        checked: r.number(ts.checked ?? 0),
        notChecked: r.number(ts.not_checked ?? 0),
        total: r.number(ts.total ?? 0),
      }),
    ),
  );
  if (proof.mixed_currency_warning)
    body.append(mixedCurrencyBanner(doc, sanitizeMixedWarning(proof.mixed_currency_warning)));
  if (proof.beyond_horizon_lines?.length > 0) {
    body.append(
      mk(
        doc,
        'p',
        'tk-nm-note tk-calc-proof-beyond',
        say('beyondHorizonNote', {
          count: r.number(proof.beyond_horizon_lines.length),
          amount: r.money(proof.beyond_horizon_total ?? 0, cur),
        }),
      ),
    );
  }
  body.append(buildProofTable(doc, proof, r, cur));
}

/** Opens the "Show me why" panel for a live finance calculation proof, or closes it if already open. */
export function openCalcProof(ctx, proof, button) {
  const { screen } = ctx;
  if (screen.panels.current() === 'calc-why') {
    screen.panels.close();
    return;
  }
  fillCalcProof(ctx, proof);
  screen.panels.open('calc-why', button);
}

/** Refreshes an open "Show me why" panel in place when calculation inputs or data change. */
export function syncCalcProofPanel(ctx, proof) {
  if (ctx.screen?.panels?.current?.() !== 'calc-why') return;
  if (!proof) {
    ctx.screen.panels.close({ refocus: false });
    return;
  }
  fillCalcProof(ctx, proof);
}
