// A data table on the note screen, with the real routes and the real change log, for pressing in tests (#3542).
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

export const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 40));
  await untilQuiet();
};

const COLUMNS = [
  { name: 'Plant', kind: 'text' },
  { name: 'Price', kind: 'money', currency: 'AUD' },
  { name: 'Planted', kind: 'date' },
  { name: 'Bed', kind: 'choice', choices: ['North', 'South'] },
];
const ROWS = [
  ['Rose', '12.5', '2026-03-01', 'North'],
  ['Fern', '4', '2026-01-15', 'South'],
  ['Mint', '3.2', null, 'North'],
];

/** The table "Plants" in the note "garden", opened there or by itself. */
export async function openData(t, { at = 'garden', rows = ROWS, columns = COLUMNS, ...more } = {}) {
  const fx = await openRealScreen(t, 'garden', more);
  const base = '/api/core/research/data';
  let n = 0;
  const ask = (requests) =>
    fx.api(`${base}/change`, { method: 'POST', body: { request_id: `made-in-a-test-${++n}`, requests } });
  const names = columns.map(({ name }) => name);
  const made = await ask([
    { op: 'create_table', as: 'plants', title: 'Plants', in: 'garden', columns },
    ...(rows.length > 0
      ? [{ op: 'add_rows', table: '$plants', columns: names.map((_, i) => ({ id: `c_${i + 1}`, kind_rev: 1 })), rows }]
      : []),
  ]);
  const id = made.answers[0].table;
  await fx.ws.load();
  await fx.ws.focusContainer(at === 'table' ? id : at);
  await settle();
  const table = () => fx.all().findLast((el) => el.classList.contains('tk-dt'));
  const inTable = (test) => fx.all(table()).find(test);
  const col = (name) => (names.includes(name) ? `c_${names.indexOf(name) + 1}` : name);
  const isCell = (i, name) => (el) =>
    el.dataset.k?.startsWith(`data-${id}|`) && el.dataset.k.endsWith(`|${i}|${col(name)}`);
  Object.assign(fx, {
    ...{ id, ask, table, inTable, col, settle },
    read: async (query = {}) => (await fx.api(`${base}/read`, { method: 'POST', body: { table: id, ...query } })).rows,
    cell: (i, name) => inTable(isCell(i, name)),
    box: (i, name) => fx.cell(i, name).querySelector('.tk-t-box'),
    text: (i, name) => fx.cell(i, name).querySelector('.tk-t-text')?._text,
    column: (name) =>
      fx.all(table()).filter((el) => el.classList.contains('tk-t-cell') && el.dataset.k.endsWith(`|${col(name)}`)).map((el) => el.querySelector('.tk-t-text')?._text), // prettier-ignore
    head: (name) => inTable((el) => el.dataset.k?.startsWith('data-col-') && el.dataset.k.endsWith(`|${col(name)}`)),
    foot: (name) => inTable((el) => el.dataset.k?.startsWith('data-foot-') && el.dataset.k.endsWith(`|${col(name)}`)),
    bar: (start) => inTable((el) => el.dataset.k?.startsWith(start)),
    number: (i) => inTable((el) => el.dataset.k?.startsWith('data-row-') && el.dataset.k.endsWith(`|${i}`)),
    tap: async (el, given = {}) => {
      el.onclick({ stopPropagation() {}, preventDefault() {}, target: el, ...given });
      await settle();
    },
    key: async (el, name, given = {}) => {
      el.onkeydown({ key: name, target: el, preventDefault() {}, stopPropagation() {}, ...given });
      await settle();
    },
  });
  fx.type = async (i, name, text, end = 'Enter') => {
    await fx.tap(fx.cell(i, name));
    await fx.key(fx.cell(i, name), 'F2');
    const box = fx.box(i, name);
    box.value = text;
    box.oninput();
    await fx.key(box, end);
  };
  return fx;
}
