// Choosing a layout (#3488): search by other names, such as kanban, by kind, and first the ones that suit what is in the
// note. A layout is one line in this list, and shows in the picker once it can be drawn.

import { fieldsFor, rawOf } from './note-fields-data.js';
import { canHaveFields, formulaOf, isEmptyValue } from './field-values.js';
import { LAYOUTS, LAYOUT_KINDS } from './layout-list.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { allLinks } from './note-screen-used.js';
import { extractNodeTags } from './tags-ui.js';
import { wordsFor } from './words.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const say = wordsFor('layouts', {
  find: 'Find a layout, like kanban or budget',
  name: 'Find a layout',
  all: 'All',
  kinds: 'Kinds of layout',
  suits: 'Suits what is in here',
  none: 'No layout matches. Try another word, such as tasks, dates or money.',
  amounts: 'amounts',
  links: 'links',
  dates: 'dates',
  lasting: 'start and end',
  todo: 'things to do',
  by: 'by {name}',
  arrange: 'Arrange',
  read: 'Read',
  plan: 'Plan',
  think: 'Think',
  numbers: 'Numbers',
  flow: 'List',
  flowHint: 'one under the other',
  flowWords: 'rows stack flow',
  columns: 'Columns',
  columnsHint: 'side by side',
  columnsWords: 'magazine newspaper masonry',
  grid: 'Grid',
  gridHint: 'cards in rows',
  gridWords: 'cards tiles',
  tabs: 'Tabs',
  tabsHint: 'one at a time',
  tabsWords: 'pages sections',
  board: 'Board',
  boardHint: 'lanes by a field or tag',
  boardWords: 'kanban lanes trello status stage swimlanes tasks',
  spatial: 'Canvas',
  spatialHint: 'place them anywhere, no edges',
  spatialWords: 'map whiteboard links free spatial endless infinite',
  table: 'Table',
  tableHint: 'fields as columns',
  tableWords: 'spreadsheet excel rows columns database budget money',
  chart: 'Chart',
  chartHint: 'bars',
  chartWords: 'bar graph budget money flow sankey line trend over time',
  calendar: 'Calendar',
  calendarHint: 'a month of days',
  calendarWords: 'month dates diary',
  schedule: 'Schedule',
  scheduleHint: 'bars from start to end',
  scheduleWords: 'gantt project plan bars roadmap dates',
  hierarchy: 'Hierarchy',
  hierarchyHint: 'what is under what',
  hierarchyWords: 'org chart tree family outline organisation',
  pivot: 'Pivot',
  pivotHint: 'totals by two fields',
  pivotWords: 'crosstab totals summary budget money',
  document: 'Document',
  documentHint: 'one page, with headings',
  documentWords: 'report article read page essay paper contents',
  main: 'Main and side',
  mainHint: 'one large, the rest beside it',
  mainWords: 'sidebar feature hero aside',
  gallery: 'Gallery',
  galleryHint: 'pictures first',
  galleryWords: 'photos pictures images wall moodboard',
  fold: 'Fold-out list',
  foldHint: 'titles that open',
  foldWords: 'accordion faq questions collapse expand',
  checklist: 'Checklist',
  checklistHint: 'tick things off',
  checklistWords: 'todo to-do tasks tick shopping done',
  flashcards: 'Flashcards',
  flashcardsHint: 'one card at a time',
  flashcardsWords: 'learn study quiz revise memory',
  pictures: 'pictures',
  steps: 'Steps',
  stepsHint: 'numbered, with arrows',
  stepsWords: 'process flow how to recipe instructions guide',
  boxes: 'Named boxes',
  boxesHint: 'SWOT and others',
  boxesWords: 'swot business model canvas pros cons now next later roadmap retro',
  matrix: 'Matrix',
  matrixHint: 'risk, or effort and value',
  matrixWords: 'eisenhower quadrant risk effort value impact decision priority',
  pyramid: 'Pyramid',
  pyramidHint: 'levels, or a funnel',
  pyramidWords: 'funnel levels priorities maslow sales',
  risks: 'risks',
  cycle: 'Cycle',
  cycleHint: 'steps that start again',
  cycleWords: 'loop circle ring repeat pdca life cycle round',
  fishbone: 'Cause and effect',
  fishboneHint: 'what leads to it',
  fishboneWords: 'fishbone ishikawa root cause why problem reasons',
  compare: 'Side by side',
  compareHint: 'two to four, field by field',
  compareWords: 'compare versus vs options choose decide',
  scatter: 'Scatter',
  scatterHint: 'two numbers, a point each',
  scatterWords: 'plot xy graph correlation two numbers dots',
  blocks: 'Blocks by size',
  blocksHint: 'as big as its amount',
  blocksWords: 'treemap share proportion part budget',
  dashboard: 'Dashboard',
  dashboardHint: 'totals first',
  dashboardWords: 'overview summary kpi totals numbers',
  bydate: 'By date',
  bydateHint: 'in order, under months',
  bydateWords: 'timeline chronological history dates order log',
  hill: 'Hill',
  hillHint: 'how far each one is',
  hillWords: 'progress status shape up percent chart',
  mind: 'Mind map',
  mindHint: 'ideas from a middle',
  mindWords: 'brainstorm ideas spider branches mindmap bubble',
  network: 'Network',
  networkHint: 'how all of it links',
  networkWords: 'graph connections relations relationships web links',
  overview: 'Overview',
  overviewHint: 'small pictures, from further away',
  overviewWords: 'zoom out birds eye map thumbnails all at once',
  overlap: 'Overlap',
  overlapHint: 'what tags have in common',
  overlapWords: 'venn diagram circles common both shared tags',
});

/** The picture of each as boxes: x, y, width and height of one after the other. */
const PICTURES = Object.freeze({
  flow: '2,3,60,8,2,14,60,8,2,25,60,8,2,36,60,6',
  columns: '2,2,18,24,2,29,18,13,23,2,18,14,23,19,18,23,44,2,18,30,44,35,18,7',
  grid: '2,2,38,18,43,2,19,18,2,23,19,19,24,23,38,19',
  tabs: '2,2,16,7,21,2,16,7,40,2,16,7,2,12,60,30',
  main: '2,2,38,40,43,2,19,11,43,16,19,11,43,30,19,12',
  gallery: '2,2,18,18,23,2,18,18,44,2,18,18,2,24,18,18,23,24,18,18,44,24,18,18',
  fold: '2,2,60,7,2,12,60,14,2,29,60,6,2,38,60,4',
  checklist: '2,3,8,8,14,4,48,6,2,18,8,8,14,19,48,6,2,33,8,8,14,34,48,6',
  flashcards: '14,2,48,4,8,8,48,4,2,14,54,28',
  steps: '2,4,14,14,20,10,4,2,26,4,14,14,44,10,4,2,50,4,12,14,2,26,14,14,20,32,4,2,26,26,14,14',
  boxes: '2,2,29,19,33,2,29,19,2,23,29,19,33,23,29,19',
  matrix:
    '8,2,17,11,27,2,17,11,46,2,17,11,8,15,17,11,27,15,17,11,46,15,17,11,8,28,17,11,27,28,17,11,46,28,17,11,2,2,3,37',
  cycle: '25,2,14,9,46,12,14,9,40,31,14,9,10,31,14,9,4,12,14,9',
  fishbone: '2,3,12,10,18,3,12,10,2,31,12,10,18,31,12,10,2,21,42,3,46,15,16,14',
  overlap: '3,8,20,28,25,8,14,28,41,8,20,28',
  pyramid: '25,2,14,9,18,13,28,9,10,24,44,9,2,35,60,8',
  document: '10,2,30,6,10,12,44,4,10,19,44,4,10,26,36,4,10,34,24,5,10,42,44,2',
  board: '2,2,18,5,2,10,18,10,2,23,18,10,23,2,18,5,23,10,18,10,44,2,18,5,44,10,18,10,44,23,18,10',
  calendar:
    '2,2,60,5,2,10,11,10,14,10,11,10,26,10,11,10,38,10,11,10,51,10,11,10,2,22,11,10,14,22,11,10,26,22,11,10,38,22,11,10,51,22,11,10,2,34,11,8,14,34,11,8',
  schedule: '2,4,24,7,14,14,20,7,24,24,26,7,40,34,20,7',
  overview:
    '2,2,36,18,6,6,8,10,16,6,8,10,26,6,8,10,42,2,20,18,46,6,12,10,2,24,60,18,6,28,10,10,20,28,10,10,34,28,10,10',
  spatial: '3,4,22,12,38,2,22,12,18,26,24,14,25,10,13,2,30,14,2,12',
  compare:
    '2,2,14,6,18,2,21,6,41,2,21,6,2,11,14,8,18,11,21,8,41,11,21,8,2,22,14,8,18,22,21,8,41,22,21,8,2,33,14,8,18,33,21,8,41,33,21,8',
  scatter: '2,2,2,40,2,40,60,2,12,30,6,6,20,22,6,6,29,26,6,6,36,13,6,6,46,16,6,6,53,5,6,6',
  blocks: '2,2,34,40,38,2,24,22,38,26,13,16,53,26,9,16',
  dashboard: '2,2,18,11,23,2,18,11,44,2,18,11,2,16,29,12,33,16,29,12,2,30,29,12,33,30,29,12',
  bydate: '2,2,12,5,17,2,45,8,17,12,45,8,2,24,12,5,17,24,45,8,17,34,45,8',
  hill: '2,38,60,3,4,30,8,8,14,18,8,8,27,6,10,10,42,18,8,8,52,30,8,8',
  mind: '23,17,18,11,2,4,14,8,2,18,14,8,2,32,14,8,48,10,14,8,48,26,14,8,16,22,7,2,41,22,7,2',
  network: '40,2,18,8,46,18,16,8,40,34,18,8,6,2,18,8,2,18,16,8,6,34,18,8,24,5,16,2,18,21,28,2,24,37,16,2',
  hierarchy: '23,2,18,9,2,18,16,8,24,18,16,8,46,18,16,8,13,34,14,8,37,34,14,8,31,11,2,7',
  table: '2,2,60,7,2,12,18,6,23,12,39,6,2,21,18,6,23,21,39,6,2,30,18,6,23,30,39,6',
  pivot:
    '2,2,16,8,21,2,12,8,35,2,12,8,49,2,13,8,2,13,16,8,21,13,12,8,35,13,12,8,49,13,13,8,2,24,16,8,21,24,12,8,35,24,12,8,49,24,13,8,2,35,60,7',
  chart: '2,4,44,8,2,17,28,8,2,30,56,8',
});

/** The words of a layout are its name, what it looks like, and other words for it. One from a newer app shows as a list. */
export const layoutName = (mode) => say(LAYOUTS.includes(mode) ? mode : 'flow');

/** A small drawing of a layout. One from a newer app has that of a list. */
export function layoutPicture(doc, id) {
  const boxes = (PICTURES[id] ?? PICTURES.flow).split(',');
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'tk-lay-pic');
  svg.setAttribute('viewBox', '0 0 64 44');
  svg.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < boxes.length; i += 4) {
    const rect = doc.createElementNS(SVG_NS, 'rect');
    for (const [n, name] of ['x', 'y', 'width', 'height'].entries()) rect.setAttribute(name, boxes[i + n]);
    rect.setAttribute('rx', '2');
    svg.append(rect);
  }
  return svg;
}

const fits = (id, query) => {
  const held = `${say(id)} ${say(`${id}Hint`)} ${say(`${id}Words`)}`.toLowerCase();
  return query.split(/\s+/).every((word) => held.includes(word));
};

/** How near a name is to what was typed. A layout that is called that comes before one that only has it as another word. */
const farFrom = (id, query) => {
  const name = say(id).toLowerCase();
  if (!query || name === query) return 0;
  return name.startsWith(query) ? 1 : 2;
};

const AMOUNTS = new Set(['money', 'number']);
const MOST = 4;
/** A picture that is an item, or one in the words of a note. */
const hasPicture = ({ kind, content_json: raw }) =>
  kind === 'image' ||
  /!\[[^\]]*\]\(|"mime[^"]*":\s*"image\//.test(typeof raw === 'string' ? raw : JSON.stringify(raw ?? ''));

/** The layouts that suit these items, each with the reason in a word or two. */
export function suggest(ctx, nodes) {
  const own = nodes.filter(canHaveFields);
  const fields = fieldsFor(ctx, own);
  const ids = new Set(nodes.map((node) => node.id));
  const links = allLinks(ctx.local).filter((e) => ids.has(e.from_id) && ids.has(e.to_id));
  const sorts = fields.filter((field) => field.kind === 'choice' && !formulaOf(field));
  const [stage] = sorts;
  const hasAmounts = own.length > 2 && fields.some(({ kind }) => AMOUNTS.has(kind));
  const todo = nodes.filter((node) => extractNodeTags(node).some((tag) => /^to-?do$/i.test(tag)));
  const dates = fields.filter(({ kind }) => kind === 'date');
  const dated = own.filter((node) => dates.some((field) => !isEmptyValue(rawOf(node, field)))).length;
  const isRisk = ['likelihood', 'impact'].every((name) => sorts.some((f) => f.name.toLowerCase() === name));
  const pictured = nodes.filter(hasPicture).length;
  const found = [
    stage && ['board', say('by', { name: stage.name })],
    todo.length > 1 && ['checklist', say('todo')],
    !stage && todo.length > 1 && ['board', say('todo')],
    sorts.length > 1 && hasAmounts && ['pivot', say('amounts')],
    ...(hasAmounts
      ? [
          ['table', say('amounts')],
          ['chart', say('amounts')],
        ]
      : []),
    isRisk && ['matrix', say('risks')],
    pictured > 2 && ['gallery', say('pictures')],
    dated > 2 && ['calendar', say('dates')],
    dated > 2 && fields.some(({ kind }) => kind === 'duration') && ['schedule', say('lasting')],
    links.length > 2 && ['spatial', say('links')],
    links.length > 2 && ['hierarchy', say('links')],
    links.length > 2 && ['mind', say('links')],
  ];
  return found.filter(Boolean).slice(0, MOST);
}

/** Builds the top of the picker once, so that the search box keeps its words while the note is drawn again. */
function build(ctx, body) {
  const { doc } = ctx;
  const find = mk(doc, 'input', 'tk-nm-input tk-lay-find');
  Object.assign(find, { type: 'search', placeholder: say('find'), autocomplete: 'off' });
  find.dataset.k = 'find-layout';
  find.setAttribute('aria-label', say('name'));
  // On a phone the keyboard would cover the layouts.
  if (!doc.defaultView?.matchMedia?.('(pointer: coarse)').matches) find.dataset.first = '1';
  const kinds = mk(doc, 'div', 'tk-lay-kinds');
  kinds.setAttribute('role', 'group');
  kinds.setAttribute('aria-label', say('kinds'));
  const list = mk(doc, 'div', 'tk-lay-list');
  const after = mk(doc, 'div', 'tk-nm-part');
  body.append(find, kinds, list, after);
  return { find, kinds, list, after, kind: null, first: null, draw: null };
}

const pickers = new WeakMap();

/**
 * Fills the picker, and returns the place under it for what else belongs to the layout. `nodes` are the items of the
 * open note, and `choose` shows a layout.
 */
/** `only` names the layouts to choose from, where not all of them fit. */
export function renderLayoutPicker(ctx, body, { mode, nodes, choose, only = null }) {
  const { doc } = ctx;
  if (!pickers.has(body)) pickers.set(body, build(ctx, body));
  const picker = pickers.get(body);
  // It opens with every layout in it again.
  if (body.parentElement?.hidden) Object.assign(picker, { kind: null }).find.value = '';
  const tiles = (all, key, whyOf = () => null) => {
    const box = mk(doc, 'div', 'tk-lay');
    for (const id of all) {
      const run = () => choose(id);
      const hint = whyOf(id) ?? say(`${id}Hint`);
      const tile = menuRow(doc, { key: `${key}-${id}`, label: say(id), hint, checked: mode === id, run });
      tile.classList.add('tk-lay-one');
      tile.append(layoutPicture(doc, id));
      picker.first ??= run;
      box.append(tile);
    }
    return box;
  };
  picker.draw = () => {
    const query = picker.find.value.trim().toLowerCase();
    picker.first = null;
    picker.kinds.textContent = '';
    for (const kind of [null, ...Object.keys(LAYOUT_KINDS)]) {
      const run = () => {
        picker.kind = kind;
        picker.draw();
        [...picker.kinds.children].find((one) => one.dataset.k === `kind-${kind ?? 'all'}`)?.focus?.();
      };
      const checked = picker.kind === kind;
      picker.kinds.append(menuRow(doc, { key: `kind-${kind ?? 'all'}`, label: say(kind ?? 'all'), checked, run }));
    }
    picker.list.textContent = '';
    picker.kinds.hidden = Boolean(only);
    const suits = query || picker.kind || only ? [] : suggest(ctx, nodes);
    if (suits.length > 0) {
      const why = new Map(suits);
      picker.list.append(
        menuHeading(doc, say('suits')),
        tiles([...why.keys()], 'suits', (id) => why.get(id)),
      );
    }
    const far = (one) => farFrom(one, query);
    const found = Object.entries(LAYOUT_KINDS)
      .filter(([kind]) => !picker.kind || picker.kind === kind)
      .map(([kind, all]) => [
        kind,
        all
          .filter((one) => (!only || only.includes(one)) && (!query || fits(one, query)))
          .sort((a, b) => far(a) - far(b)),
      ])
      .filter(([, left]) => left.length > 0)
      .sort(([, [a]], [, [b]]) => far(a) - far(b));
    for (const [kind, left] of found) {
      picker.list.append(menuHeading(doc, say(kind)), tiles(left, 'layout'));
    }
    if (!picker.first) picker.list.append(mk(doc, 'p', 'tk-nm-note', say('none')));
  };
  picker.find.oninput = picker.draw;
  picker.find.onkeydown = (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing || !picker.find.value.trim()) return;
    ev.preventDefault();
    picker.first?.();
  };
  picker.draw();
  return picker.after;
}
