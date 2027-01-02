// The note "jobs" as a table, for pressing in tests (#3346).
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

export const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 40));
  await untilQuiet();
};

/** What the user changed in the open view of a note and did not save, or null. */
export function draftIn(fx, id = 'jobs') {
  const find =
    "SELECT * FROM view_overrides WHERE owner_id = 'app:draft' AND target_container_id = ? AND deleted_at IS NULL";
  const row = fx.db.db.prepare(find).get(id);
  return row ? { id: row.id, ...JSON.parse(row.deltas_json) } : null;
}

/** Types a new row in its box. */
export const addRow = async (fx, name, key = 'new-row') => {
  await fx.click(fx.byKey(key));
  const box = fx.byKey(`box-${key}`);
  box.value = name;
  box.oninput();
  box.onkeydown({ key: 'Escape', target: box, preventDefault() {}, stopPropagation() {} });
  await settle();
  await settle();
};

/** The note "jobs" as a table of two items, with a cost, a date, a choice and an owner. */
export async function openTable(t, options) {
  const fx = await openRealScreen(t, 'jobs', options);
  const ids = {};
  const make = async (name, kind, more = {}) => {
    const { field } = await fx.api('/api/core/research/fields', { method: 'POST', body: { name, kind, ...more } });
    ids[name] = field.id;
  };
  await make('Cost', 'money', { settings: { currency: 'AUD' } });
  await make('Due', 'date');
  await make('Owner', 'text');
  const set = { [ids.Cost]: 420.5, [ids.Due]: '2027-02-01', [ids.Owner]: 'Ann' };
  const { rev } = fx.repo.getNode('gate');
  await fx.api('/api/core/research/fields/values', {
    method: 'POST',
    body: { changes: [{ node_id: 'gate', expected_rev: rev, set }] },
  });
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'table' });
  await fx.ws.load();
  await settle();
  const key = (row, name) => `cell-${row}|${ids[name] ?? name}`;
  Object.assign(fx, {
    ids,
    cell: (row, name) => fx.byKey(key(row, name)),
    box: (row, name) => fx.byKey(`box-${key(row, name)}`),
    text: (row, name) => fx.cell(row, name).querySelector('.tk-t-text')._text,
    props: (id) => JSON.parse(fx.repo.getNode(id).properties_json),
    key: async (el, name, more = {}) => {
      const taken = { is: false };
      const ev = { key: name, target: el, preventDefault: () => (taken.is = true), stopPropagation() {}, ...more };
      el.onkeydown(ev);
      await settle();
      return taken.is;
    },
    paste: async (el, text) => {
      const ev = { target: el, preventDefault() {}, stopPropagation() {}, clipboardData: { getData: () => text } };
      await el.closest('.tk-table').onpaste(ev);
      await settle();
    },
    isAt: (row, name) => fx.doc.activeElement === fx.cell(row, name),
  });
  /** Types over a cell and ends with a key. */
  fx.type = async (row, name, text, end = 'Enter') => {
    fx.cell(row, name).focus();
    await fx.key(fx.cell(row, name), text[0] === ' ' ? 'F2' : text[0]);
    const box = fx.box(row, name);
    box.value = text;
    box.oninput();
    await fx.key(box, end);
  };
  return fx;
}
