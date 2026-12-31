// The lists in a copy of everything (#3590), as CSV: tables, links, comments, highlights, timelines and whatever has no
// place in the words of a note. Also drawings, as pictures that any browser opens.
import { NAME } from '../web/note-rules.js';
import { partsOf as shapesOf } from '../web/ink-style.js';
import { penOf } from '../web/ink-pens.js';
import { pointsOf } from '../web/ink-first.js';
import { asText, csvText, tableText, valueIn } from '../web/table-text.js';
import { asWords } from './core-data-choices.mjs';
import { listComments } from './core-repo-comments.mjs';
import { DATASET_TABLE_RE, readDatasetColumns } from './core-repo-dataset-columns.mjs';
import { listMarks } from './core-repo-marks.mjs';
import { maySay, openPart, withoutAnswers } from './export-private.mjs';

const cell = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  return asText(typeof value === 'object' ? JSON.stringify(value) : String(value));
};
const list = (heads, rows) => (rows.length > 0 ? csvText([heads, ...rows.map((row) => row.map(cell))]) : null);

/** A row for each item, with what its file does not say. */
export const allNotes = (rows) =>
  list(
    ['File', 'Title', 'Kind', 'Tags', 'Checked', 'Made', 'Changed', 'Also in', 'Other details'],
    rows.map(({ node, path, title, tags, alsoIn, details }) => [
      path,
      title,
      node.kind,
      tags.join(', '),
      node.trust_status,
      node.created_at,
      node.updated_at,
      alsoIn.join('\n'),
      Object.keys(details).length > 0 ? details : '',
    ]),
  );

/** What the app keeps for itself, whole, so that nothing is left out without a word. */
export const otherRecords = (own) =>
  list(
    ['Title', 'Kind', 'Made', 'Changed', 'Contents', 'Details'],
    own.map((one) => [
      one.title,
      one.kind,
      one.created_at,
      one.updated_at,
      withoutAnswers(one.content),
      withoutAnswers(one.props),
    ]),
  );

export function links({ db, privacyTier }, pathOf, byId) {
  const isShown = (id) => pathOf(id) && !byId.get(id)?.isClosed;
  const open = privacyTier === 'tier1_private' ? (one) => one : openPart;
  // What a drawing is on is said by where its file is.
  const rows = db
    .prepare(
      `SELECT e.* FROM edges e JOIN nodes n ON n.id = e.from_id
       WHERE e.deleted_at IS NULL AND NOT (e.kind = 'annotates' AND n.kind = 'ink') ORDER BY e.rowid`,
    )
    .all();
  return list(
    ['From', 'To', 'Kind', 'Label', 'Why', 'Direction', 'Checked', 'Made', 'Details'],
    rows
      .filter((e) => isShown(e.from_id) && isShown(e.to_id))
      .map((e) => [e, open(JSON.parse(e.properties_json || '{}'))])
      // One that is marked itself stays behind whole.
      .filter(([, props]) => props !== null)
      .map(([e, { label, why, ...rest }]) => {
        const details = Object.keys(rest).length > 0 ? rest : '';
        const at = [pathOf(e.from_id), pathOf(e.to_id)];
        return [...at, e.kind, label, why, e.direction_mode, e.trust_status, e.created_at, details];
      }),
  );
}

const WHO = { you: 'You', window: 'You or an assistant, in the assistant’s app', assistant: 'An assistant' };
/** Words that were kept from a note which are now only in a closed part of it are left out. */
export function comments(studioDb, pathOf, byId) {
  const all = listComments(studioDb, { isUser: true }).comments;
  const ids = new Set(all.map((c) => c.id));
  const rows = all
    .filter((c) => !byId.get(c.id)?.isClosed)
    .map((c) => {
      const kept = typeof c.quote === 'string' ? c.quote : (c.quote?.words ?? '');
      const quote = maySay(byId.get(c.node_id), kept) ? kept : '';
      return [c.id, pathOf(c.node_id), WHO[c.by], c.at, c.body, quote, c.is_open ? 'Open' : 'Done', c.reply_to];
    });
  const heads = ['Comment', 'On', 'By', 'Made', 'Words', 'About these words', 'State', 'Answers comment'];
  return { ids, text: list(heads, rows) };
}

export function highlights(studioDb, pathOf, byId) {
  const { marks } = listMarks(studioDb, { isUser: true });
  return list(
    ['In', 'Words', 'Colour'],
    marks.filter((m) => maySay(byId.get(m.node_id), m.words)).map((m) => [pathOf(m.node_id), m.words, m.color]),
  );
}

export function timelines({ db, privacyTier }, pathOf, byId) {
  const open = privacyTier === 'tier1_private' ? (one) => one : openPart;
  const all = db
    .prepare(
      `SELECT c.*, t.name, t.container_id FROM timeline_cues c JOIN timeline_tracks t ON t.id = c.track_id
       WHERE t.deleted_at IS NULL ORDER BY t.rowid, c.at_ms, c.rowid`,
    )
    .all();
  const rows = all.filter((c) => !byId.get(c.container_id)?.isClosed);
  return list(
    ['In', 'Timeline', 'Starts after (ms)', 'Lasts (ms)', 'Step', 'Item', 'What changes'],
    rows.map((c) => [
      pathOf(c.container_id),
      c.name,
      c.at_ms,
      c.duration_ms,
      c.step_idx,
      pathOf(c.target_node_id),
      open(JSON.parse(c.props_json || '{}')) ?? '',
    ]),
  );
}

export const fieldList = (fields) =>
  list(
    ['Field', 'Kind', 'Choices', 'Settings'],
    fields.map((f) => [
      f.name,
      f.kind,
      f.choices.map((c) => c.name).join(', '),
      Object.keys(f.settings).length > 0 ? f.settings : '',
    ]),
  );

export const allFiles = (rows) => list(['File', 'Bytes', 'SHA-256'], rows);

export const hasValue = (node, field) => valueIn(node, field) !== null;

/** The items of a note with their fields, or null when none of them has one. */
export function tableOf(nodes, fields) {
  const cols = fields.filter((field) => nodes.some((node) => valueIn(node, field)));
  return cols.length > 0 ? tableText({ cols: [NAME, ...cols], nodes }) : null;
}

/** The data tables, which are read when their turn comes because they can be large. */
export function dataTables(db, byId) {
  const all = db
    .prepare(
      `SELECT d.*, n.title FROM datasets d JOIN nodes n ON n.id = d.dataset_id
       WHERE n.deleted_at IS NULL ORDER BY d.created_at, d.dataset_id`,
    )
    .all();
  const open = all.filter((reg) => byId.has(reg.dataset_id) && !byId.get(reg.dataset_id).isClosed);
  return open.map((reg) => ({
    title: reg.title,
    make: () => {
      const columns = readDatasetColumns(reg)
        .filter((c) => (c.hidden_by ?? null) === null)
        .map((c) => ({ ...c, choices: c.choices ?? [] }))
        .sort((x, y) => (x.place ?? 0) - (y.place ?? 0));
      if (!DATASET_TABLE_RE.test(reg.table_name)) return null;
      // A row that was taken out stays in the table with a mark. A table in the form from before has none.
      const has = db.prepare('SELECT name FROM pragma_table_info(?)').all(reg.table_name);
      const only = has.some((c) => c.name === 'hidden_by') ? 'WHERE hidden_by IS NULL' : '';
      const names = ['row_id', ...columns.map((c) => c.col)].join(', ');
      const rows = db.prepare(`SELECT ${names} FROM ${reg.table_name} ${only} ORDER BY row_id`).raw().all();
      return csvText([
        columns.map((c) => cell(c.header ?? c.col)),
        ...rows.map(([, ...values]) =>
          values.map((v, i) => cell(Buffer.isBuffer(v) ? `base64:${v.toString('base64')}` : asWords(columns[i], v))),
        ),
      ]);
    },
  }));
}

/** The colours of the theme change with it. In a file they are the ones of the light theme. */
const TONES = {
  ink: '#1f2937',
  pink: '#a3264f',
  yellow: '#7a4f00',
  green: '#28602e',
  blue: '#1f5290',
  violet: '#6d28d9',
};
const escaped = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A drawing as SVG, or null when it has no lines. */
export function drawingOf(db, ink) {
  const strokes = db
    .prepare('SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq, rowid')
    .all(ink.id);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const paths = [];
  for (const one of strokes) {
    // A line without the size of what it was drawn on goes from 0 to 1.
    const size = one.coord_unit === 'norm' && !one.ref_w ? { ref_w: 1000, ref_h: 1000 } : {};
    const points = pointsOf({ ...one, ...size }).filter((p) => p.slice(0, 2).every(Number.isFinite));
    if (points.length === 0) continue;
    const pen = penOf(ink.properties_json, one.stroke_id);
    const paint = escaped(pen.tone ? (TONES[pen.tone] ?? '#1f2937') : one.color);
    for (const [x, y] of points) {
      box[0] = Math.min(box[0], x - one.width);
      box[1] = Math.min(box[1], y - one.width);
      box[2] = Math.max(box[2], x + one.width);
      box[3] = Math.max(box[3], y + one.width);
    }
    const shapes = shapesOf(points, pen, one.width).map(({ d, isFilled, width, dashes }) =>
      isFilled
        ? `<path d="${d}" fill="${paint}"/>`
        : `<path d="${d}" fill="none" stroke="${paint}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dashes ? ` stroke-dasharray="${dashes}"` : ''}/>`,
    );
    paths.push(`<g${pen.strength ? ` opacity="${pen.strength}"` : ''}>${shapes.join('')}</g>`);
  }
  if (paths.length === 0) return null;
  const [x, y, right, bottom] = box.map((n) => Math.round(n * 10) / 10);
  const [w, h] = [right - x, bottom - y];
  const sizes = `width="${Math.ceil(w)}" height="${Math.ceil(h)}" viewBox="${x} ${y} ${w} ${h}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" ${sizes}>\n${paths.join('\n')}\n</svg>\n`;
}
