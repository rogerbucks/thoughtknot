// Unified "/" Slash Command palette for layout, chrome, span, tab, element, map, /calm, and lifecycle (#3115 Slice 4).

export const SLASH_COMMANDS = Object.freeze([
  // Layout commands
  {
    id: 'spatial',
    command: '/spatial',
    category: 'layout',
    label: 'Switch layout to Canvas',
    action: { type: 'set_layout', layout_mode: 'spatial' },
  },
  {
    id: 'columns',
    command: '/columns',
    category: 'layout',
    label: 'Switch layout to Columns',
    action: { type: 'set_layout', layout_mode: 'columns' },
  },
  {
    id: 'grid',
    command: '/grid',
    category: 'layout',
    label: 'Switch layout to 2D Grid',
    action: { type: 'set_layout', layout_mode: 'grid' },
  },
  {
    id: 'flow',
    command: '/flow',
    category: 'layout',
    label: 'Switch layout to Flow',
    action: { type: 'set_layout', layout_mode: 'flow' },
  },
  {
    id: 'tabs',
    command: '/tabs',
    category: 'layout',
    label: 'Switch layout to Tabs',
    action: { type: 'set_layout', layout_mode: 'tabs' },
  },
  {
    id: 'table',
    command: '/table',
    category: 'layout',
    label: 'Switch layout to Editable Table',
    action: { type: 'set_layout', layout_mode: 'table' },
  },
  {
    id: 'chart',
    command: '/chart',
    category: 'layout',
    label: 'Switch layout to Chart',
    action: { type: 'set_layout', layout_mode: 'chart' },
  },
  {
    id: 'autolayout-hierarchy',
    command: '/autolayout hierarchy',
    category: 'layout',
    label: 'Tidy up the canvas: from the top down',
    action: { type: 'auto_layout', kind: 'hierarchy' },
  },
  {
    id: 'autolayout-cluster',
    command: '/autolayout cluster',
    category: 'layout',
    label: 'Tidy up the canvas: linked items together',
    action: { type: 'auto_layout', kind: 'cluster' },
  },
  {
    id: 'autolayout-grid',
    command: '/autolayout grid',
    category: 'layout',
    label: 'Tidy up the canvas: in a grid',
    action: { type: 'auto_layout', kind: 'tidy_grid' },
  },
  {
    id: 'autolayout-align',
    command: '/autolayout align',
    category: 'layout',
    label: 'Tidy up the canvas: line up and space out',
    action: { type: 'auto_layout', kind: 'align_distribute' },
  },
  // Chrome & Nesting commands
  {
    id: 'unbounded',
    command: '/unbounded',
    category: 'chrome',
    label: 'Chrome: Unbounded (hover drag handle)',
    action: { type: 'set_chrome', chrome: 'unbounded' },
  },
  {
    id: 'whisper',
    command: '/whisper',
    category: 'chrome',
    label: 'Chrome: Whisper hairlines',
    action: { type: 'set_chrome', chrome: 'whisper' },
  },
  {
    id: 'boxed',
    command: '/boxed',
    category: 'chrome',
    label: 'Chrome: Boxed cards',
    action: { type: 'set_chrome', chrome: 'boxed' },
  },
  {
    id: 'flush',
    command: '/flush',
    category: 'chrome',
    label: 'Nesting: Flush full width',
    action: { type: 'set_nesting', nesting_style: 'flush' },
  },
  {
    id: 'indented',
    command: '/indented',
    category: 'chrome',
    label: 'Nesting: Indented hierarchy',
    action: { type: 'set_nesting', nesting_style: 'indented' },
  },
  // Span commands
  {
    id: 'span-1x1',
    command: '/span 1x1',
    category: 'span',
    label: 'Grid span 1×1',
    action: { type: 'set_span', col_span: 1, row_span: 1 },
  },
  {
    id: 'span-2x1',
    command: '/span 2x1',
    category: 'span',
    label: 'Grid span 2×1 (wide)',
    action: { type: 'set_span', col_span: 2, row_span: 1 },
  },
  {
    id: 'span-2x2',
    command: '/span 2x2',
    category: 'span',
    label: 'Grid span 2×2 (hero)',
    action: { type: 'set_span', col_span: 2, row_span: 2 },
  },
  // Tab commands
  {
    id: 'tab-add',
    command: '/tab add',
    category: 'tab',
    label: 'Add a new Tab container',
    action: { type: 'tab_add' },
  },
  {
    id: 'tab-tearoff',
    command: '/tab tearoff',
    category: 'tab',
    label: 'Tear off active tab to Column / Frame',
    action: { type: 'tab_tearoff' },
  },
  // Element commands
  {
    id: 'text',
    command: '/text',
    category: 'element',
    label: 'Insert Text element',
    action: { type: 'create_element', kind: 'text' },
  },
  {
    id: 'note',
    command: '/note',
    category: 'element',
    label: 'Insert nested Note container',
    action: { type: 'create_container', kind: 'note' },
  },
  {
    id: 'group',
    command: '/group',
    category: 'element',
    label: 'Add a group: a heading with items under it',
    action: { type: 'create_container', kind: 'section' },
  },
  {
    id: 'media',
    command: '/media',
    category: 'element',
    label: 'Insert Media element',
    action: { type: 'create_element', kind: 'media' },
  },
  {
    id: 'data',
    command: '/data',
    category: 'element',
    label: 'Insert Data element',
    action: { type: 'create_element', kind: 'data' },
  },
  {
    id: 'ink',
    command: '/ink',
    category: 'element',
    label: 'Toggle Ink drawing / visibility',
    action: { type: 'toggle_ink' },
  },
  // Map commands
  {
    id: 'map',
    command: '/map',
    category: 'map',
    label: 'Insert a canvas',
    action: { type: 'create_container', kind: 'map', default_layout: 'spatial' },
  },
  {
    id: 'freeze',
    command: '/freeze',
    category: 'map',
    label: 'Freeze a canvas in this note as it is now',
    action: { type: 'freeze_snapshot' },
  },
  // Calm mode
  {
    id: 'calm',
    command: '/calm',
    category: 'calm',
    label: 'Toggle Calm / Focus Mode (temporary override)',
    action: { type: 'toggle_calm' },
  },
  // Lifecycle commands
  {
    id: 'save',
    command: '/save',
    category: 'lifecycle',
    label: 'Promote ephemeral surface to Saved',
    action: { type: 'promote_surface' },
  },
  {
    id: 'close',
    command: '/close',
    category: 'lifecycle',
    label: 'Quiet-close ephemeral surface (30-day bin)',
    action: { type: 'close_surface' },
  },
  {
    id: 'archive',
    command: '/archive',
    category: 'lifecycle',
    label: 'Archive selected node',
    action: { type: 'set_lifecycle', lifecycle_status: 'archived' },
  },
  {
    id: 'revert',
    command: '/revert',
    category: 'lifecycle',
    label: 'Revert node to previous revision',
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
      c.label.toLowerCase().includes(clean) ||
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
      label: `Grid span ${col_span}×${row_span}`,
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
  if (!cmd || !cmd.action) return { ok: false, error: `Unknown slash command: ${String(input)}` };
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
  panel.setAttribute('aria-label', 'Slash command palette');

  const input = doc.createElement('input');
  input.type = 'search';
  input.className = 'tk-slash-input';
  input.placeholder = 'Type a / command (e.g. /grid, /calm, /span 2x1, /freeze)…';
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
      lbl.textContent = cmd.label;
      li.append(code, lbl);
      li.onclick = () => {
        close();
        onExecute?.(cmd);
      };
      list.appendChild(li);
    });
  }

  function open(initialQuery = '/') {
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
