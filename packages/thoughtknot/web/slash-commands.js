// Unified "/" Slash Command palette for layout, chrome, span, tab, element, map, /calm, and lifecycle (#3115 Slice 4).

import { wordsFor } from './words.js';

const say = wordsFor('slashPalette', {
  name: 'Slash command palette',
  type: 'Type a / command (e.g. {examples})…',
  span: 'Grid span {columns}×{rows}',
  unknown: 'Unknown slash command: {command}',
});

/** What each command does, by its id. What is typed, such as `/grid`, is the same in every language. */
const sayCommand = wordsFor('slashCommands', {
  spatial: 'Switch layout to Canvas',
  columns: 'Switch layout to Columns',
  grid: 'Switch layout to 2D Grid',
  flow: 'Switch layout to Flow',
  tabs: 'Switch layout to Tabs',
  table: 'Switch layout to Editable Table',
  chart: 'Switch layout to Chart',
  'autolayout-hierarchy': 'Tidy up the canvas: from the top down',
  'autolayout-cluster': 'Tidy up the canvas: linked items together',
  'autolayout-grid': 'Tidy up the canvas: in a grid',
  'autolayout-align': 'Tidy up the canvas: line up and space out',
  unbounded: 'Chrome: Unbounded (hover drag handle)',
  whisper: 'Chrome: Whisper hairlines',
  boxed: 'Chrome: Boxed cards',
  flush: 'Nesting: Flush full width',
  indented: 'Nesting: Indented hierarchy',
  'span-1x1': 'Grid span 1×1',
  'span-2x1': 'Grid span 2×1 (wide)',
  'span-2x2': 'Grid span 2×2 (hero)',
  'tab-add': 'Add a new Tab container',
  'tab-tearoff': 'Tear off active tab to Column / Frame',
  text: 'Insert Text element',
  note: 'Insert nested Note container',
  group: 'Add a group: a heading with items under it',
  media: 'Insert Media element',
  data: 'Insert Data element',
  ink: 'Toggle Ink drawing / visibility',
  map: 'Insert a canvas',
  freeze: 'Freeze a canvas in this note as it is now',
  calm: 'Toggle Calm / Focus Mode (temporary override)',
  save: 'Promote ephemeral surface to Saved',
  close: 'Quiet-close ephemeral surface (30-day bin)',
  archive: 'Archive selected node',
  revert: 'Revert node to previous revision',
});

/** What a command does, as the user reads it. A size that is not in the list says its numbers. */
export const commandLabel = ({ id, action }) =>
  sayCommand.has(id) ? sayCommand(id) : say('span', { columns: action.col_span, rows: action.row_span });

export const SLASH_COMMANDS = Object.freeze([
  // Layout commands
  {
    id: 'spatial',
    command: '/spatial',
    category: 'layout',
    action: { type: 'set_layout', layout_mode: 'spatial' },
  },
  {
    id: 'columns',
    command: '/columns',
    category: 'layout',
    action: { type: 'set_layout', layout_mode: 'columns' },
  },
  {
    id: 'grid',
    command: '/grid',
    category: 'layout',
    action: { type: 'set_layout', layout_mode: 'grid' },
  },
  {
    id: 'flow',
    command: '/flow',
    category: 'layout',
    action: { type: 'set_layout', layout_mode: 'flow' },
  },
  {
    id: 'tabs',
    command: '/tabs',
    category: 'layout',
    action: { type: 'set_layout', layout_mode: 'tabs' },
  },
  {
    id: 'table',
    command: '/table',
    category: 'layout',
    action: { type: 'set_layout', layout_mode: 'table' },
  },
  {
    id: 'chart',
    command: '/chart',
    category: 'layout',
    action: { type: 'set_layout', layout_mode: 'chart' },
  },
  {
    id: 'autolayout-hierarchy',
    command: '/autolayout hierarchy',
    category: 'layout',
    action: { type: 'auto_layout', kind: 'hierarchy' },
  },
  {
    id: 'autolayout-cluster',
    command: '/autolayout cluster',
    category: 'layout',
    action: { type: 'auto_layout', kind: 'cluster' },
  },
  {
    id: 'autolayout-grid',
    command: '/autolayout grid',
    category: 'layout',
    action: { type: 'auto_layout', kind: 'tidy_grid' },
  },
  {
    id: 'autolayout-align',
    command: '/autolayout align',
    category: 'layout',
    action: { type: 'auto_layout', kind: 'align_distribute' },
  },
  // Chrome & Nesting commands
  {
    id: 'unbounded',
    command: '/unbounded',
    category: 'chrome',
    action: { type: 'set_chrome', chrome: 'unbounded' },
  },
  {
    id: 'whisper',
    command: '/whisper',
    category: 'chrome',
    action: { type: 'set_chrome', chrome: 'whisper' },
  },
  {
    id: 'boxed',
    command: '/boxed',
    category: 'chrome',
    action: { type: 'set_chrome', chrome: 'boxed' },
  },
  {
    id: 'flush',
    command: '/flush',
    category: 'chrome',
    action: { type: 'set_nesting', nesting_style: 'flush' },
  },
  {
    id: 'indented',
    command: '/indented',
    category: 'chrome',
    action: { type: 'set_nesting', nesting_style: 'indented' },
  },
  // Span commands
  {
    id: 'span-1x1',
    command: '/span 1x1',
    category: 'span',
    action: { type: 'set_span', col_span: 1, row_span: 1 },
  },
  {
    id: 'span-2x1',
    command: '/span 2x1',
    category: 'span',
    action: { type: 'set_span', col_span: 2, row_span: 1 },
  },
  {
    id: 'span-2x2',
    command: '/span 2x2',
    category: 'span',
    action: { type: 'set_span', col_span: 2, row_span: 2 },
  },
  // Tab commands
  {
    id: 'tab-add',
    command: '/tab add',
    category: 'tab',
    action: { type: 'tab_add' },
  },
  {
    id: 'tab-tearoff',
    command: '/tab tearoff',
    category: 'tab',
    action: { type: 'tab_tearoff' },
  },
  // Element commands
  {
    id: 'text',
    command: '/text',
    category: 'element',
    action: { type: 'create_element', kind: 'text' },
  },
  {
    id: 'note',
    command: '/note',
    category: 'element',
    action: { type: 'create_container', kind: 'note' },
  },
  {
    id: 'group',
    command: '/group',
    category: 'element',
    action: { type: 'create_container', kind: 'section' },
  },
  {
    id: 'media',
    command: '/media',
    category: 'element',
    action: { type: 'create_element', kind: 'media' },
  },
  {
    id: 'data',
    command: '/data',
    category: 'element',
    action: { type: 'create_element', kind: 'data' },
  },
  {
    id: 'ink',
    command: '/ink',
    category: 'element',
    action: { type: 'toggle_ink' },
  },
  // Map commands
  {
    id: 'map',
    command: '/map',
    category: 'map',
    action: { type: 'create_container', kind: 'map', default_layout: 'spatial' },
  },
  {
    id: 'freeze',
    command: '/freeze',
    category: 'map',
    action: { type: 'freeze_snapshot' },
  },
  // Calm mode
  {
    id: 'calm',
    command: '/calm',
    category: 'calm',
    action: { type: 'toggle_calm' },
  },
  // Lifecycle commands
  {
    id: 'save',
    command: '/save',
    category: 'lifecycle',
    action: { type: 'promote_surface' },
  },
  {
    id: 'close',
    command: '/close',
    category: 'lifecycle',
    action: { type: 'close_surface' },
  },
  {
    id: 'archive',
    command: '/archive',
    category: 'lifecycle',
    action: { type: 'set_lifecycle', lifecycle_status: 'archived' },
  },
  {
    id: 'revert',
    command: '/revert',
    category: 'lifecycle',
    action: { type: 'revert_revision' },
  },
]);

/** Filters registered slash commands by query prefix/substring (with optional leading "/"). */
export function filterSlashCommands(query = '') {
  const clean = String(query || '')
    .trim()
    .replace(/^\/+/, '')
    .toLowerCase();
  if (!clean) return [...SLASH_COMMANDS];
  return SLASH_COMMANDS.filter(
    (c) =>
      c.command.toLowerCase().includes(clean) ||
      commandLabel(c).toLowerCase().includes(clean) ||
      c.category.toLowerCase().includes(clean),
  );
}

/** Parses and resolves a slash command string (including custom `/span CxR` args) into an executable action. */
export function parseSlashCommand(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const normalized = raw.startsWith('/') ? raw : `/${raw}`;
  const spanMatch = /^\/span\s+(\d+)\s*[x×]\s*(\d+)$/i.exec(normalized);
  if (spanMatch) {
    const col_span = Math.max(1, Number.parseInt(spanMatch[1], 10));
    const row_span = Math.max(1, Number.parseInt(spanMatch[2], 10));
    return {
      id: `span-${col_span}x${row_span}`,
      command: `/span ${col_span}x${row_span}`,
      category: 'span',
      action: { type: 'set_span', col_span, row_span },
    };
  }
  const lower = normalized.toLowerCase();
  const exact = SLASH_COMMANDS.find((c) => c.command.toLowerCase() === lower);
  if (exact) return exact;
  const hits = filterSlashCommands(normalized);
  return hits.length === 1 ? hits[0] : null;
}

/** Executes a parsed slash command against the provided action handler map. */
export async function executeSlashCommand(input, handlers = {}) {
  const cmd = typeof input === 'string' ? parseSlashCommand(input) : input;
  if (!cmd || !cmd.action) return { ok: false, error: say('unknown', { command: String(input) }) };
  const fn = handlers[cmd.action.type] || handlers.onAction;
  if (typeof fn !== 'function') return { ok: true, command: cmd, action: cmd.action, handled: false };
  const result = await fn(cmd.action, cmd);
  return { ok: true, command: cmd, action: cmd.action, handled: true, result };
}

/** Creates an accessible keyboard-driven "/" Slash Command palette UI widget. */
export function createSlashPalette({ doc = globalThis.document, hostEl, onExecute }) {
  const panel = doc.createElement('div');
  panel.className = 'tk-slash-palette';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');

  const input = doc.createElement('input');
  input.type = 'search';
  input.className = 'tk-slash-input';
  // Again each time it opens, because the user can choose another language.
  const name = () => {
    panel.setAttribute('aria-label', say('name'));
    input.placeholder = say('type', { examples: '/grid, /calm, /span 2x1, /freeze' });
  };
  name();
  panel.appendChild(input);

  const list = doc.createElement('ul');
  list.className = 'tk-slash-list';
  list.setAttribute('role', 'listbox');
  panel.appendChild(list);

  let activeIdx = 0;
  let currentItems = [...SLASH_COMMANDS];

  function renderList() {
    list.textContent = '';
    currentItems = filterSlashCommands(input.value);
    if (activeIdx >= currentItems.length) activeIdx = 0;
    currentItems.forEach((cmd, idx) => {
      const li = doc.createElement('li');
      li.className = `tk-slash-item${idx === activeIdx ? ' active' : ''}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', idx === activeIdx ? 'true' : 'false');
      const code = doc.createElement('code');
      code.textContent = cmd.command;
      const lbl = doc.createElement('span');
      lbl.textContent = commandLabel(cmd);
      li.append(code, lbl);
      li.onclick = () => {
        close();
        onExecute?.(cmd);
      };
      list.appendChild(li);
    });
  }

  function open(initialQuery = '/') {
    name();
    panel.hidden = false;
    input.value = initialQuery;
    activeIdx = 0;
    renderList();
    input.focus();
  }

  function close() {
    panel.hidden = true;
  }

  input.oninput = () => {
    activeIdx = 0;
    renderList();
  };

  input.onkeydown = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (currentItems.length > 0) activeIdx = (activeIdx + 1) % currentItems.length;
      renderList();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (currentItems.length > 0) activeIdx = (activeIdx - 1 + currentItems.length) % currentItems.length;
      renderList();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const parsed = parseSlashCommand(input.value) || currentItems[activeIdx];
      if (parsed) {
        close();
        onExecute?.(parsed);
      }
    }
  };

  if (hostEl) hostEl.appendChild(panel);
  return { panel, open, close, isOpen: () => !panel.hidden, run: onExecute };
}
