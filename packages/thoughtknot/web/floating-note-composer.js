// Floating in-context Quick-Note Composer (#3174).
// Supports smart auto-context pill (override/detach), mixed-media capture (text, images/files via
// paste/drop/picker, inline Ink sketch, key-value data fields, tags), inline contextual note
// rendering, and Tier 1/Tier 2 privacy enforcement with zero innerHTML.
(function () {
  const say = window.__TK_WORDS__.wordsFor('newNote', {
    dashboard: 'Dashboard',
    review: 'Review',
    history: 'History',
    general: 'General',
    unattached: 'Unattached',
    context: 'Context',
    sketch: 'Sketch Note',
    quick: 'Quick Note',
    contextual: 'Contextual Notes',
    addNote: '+ Note',
    hidden: '🔒 Tier 1 hidden',
    inkTitle: 'Inline Ink Sketch',
    undo: '↩ Undo',
    clear: 'Clear',
    inkPad: 'Inline ink sketch pad',
    kb: '{size} KB',
    blocked: '(Tier 1 blocked)',
    remove: 'Remove {name}',
    attachment: 'attachment',
    fieldName: 'Field name',
    value: 'Value',
    fieldValue: 'Field value',
    removeField: 'Remove data field',
    tooBig: {
      one: '{count} file was not added. Only a picture up to {size} KB can be added here. Open ThoughtKnot itself to add other files.',
      other:
        '{count} files were not added. Only a picture up to {size} KB can be added here. Open ThoughtKnot itself to add other files.',
    },
    flagged: {
      one: '{count} Tier 1 private file flagged and will be omitted from Tier 2 save.',
      other: '{count} Tier 1 private files flagged and will be omitted from Tier 2 save.',
    },
    saving: 'Saving. You can close this box, and it goes on.',
    addAgain: 'Add again before you save, because only words are kept: {files}',
    savedWithout: {
      one: 'Saved note (omitted {count} Tier 1 private attachment).',
      other: 'Saved note (omitted {count} Tier 1 private attachments).',
    },
    notAllFiles: 'The note is saved, but not all of its files. {reasons}',
    empty: 'Add note text, an attachment, a sketch, or a data field before saving.',
    notSaved: 'Could not save note: {reason}',
    stillHere: 'It is still in the New Note box, so you can try again.',
    title: 'Title',
    note: 'Note',
    tags: 'Tags',
    newNote: 'New Note',
  });
  const { screenName } = window.__TK_WORDS__.names;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const MAX_INLINE_IMAGE_BYTES = 262144;
  function getLensLabels() {
    const reg = window.__TK_VIEW_REGISTRY__;
    if (reg && typeof reg.getLensLabels === 'function') {
      return Object.fromEntries(Object.entries(reg.getLensLabels()).map(([id, name]) => [id, screenName(name)]));
    }
    return { dashboard: say('dashboard'), review: say('review'), history: say('history') };
  }

  function lensDisplayLabel(id) {
    const labels = getLensLabels();
    if (id && labels[id]) return labels[id];
    const s = String(id || '').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : say('dashboard');
  }

  function mk(doc, tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function hasPrivateSegment(raw) {
    if (typeof raw !== 'string' || !raw) return false;
    let decoded = raw;
    for (let i = 0; i < 2; i += 1) {
      try {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      } catch {
        break;
      }
    }
    const norm = decoded.replace(/\\/g, '/').toLowerCase();
    return (
      norm.includes('/private/') ||
      norm.startsWith('private/') ||
      raw.replace(/\\/g, '/').toLowerCase().includes('/private/')
    );
  }

  function isMediaBlockPrivacyBlocked(block, opts = { activeZone: 'research' }) {
    const shared = window.__TK_STAGE2_MODULES__?.['./multimedia-block-view.js']?.isMediaBlockPrivacyBlocked;
    if (typeof shared === 'function' && shared(block, opts)) return true;
    const activeZone = opts?.activeZone || 'research';
    if (activeZone === 'private') return false;
    const tier = String(block?.privacy_tier || '').toLowerCase();
    if (tier === 'tier1_private' || tier === 'private' || tier === 'tier1') return true;
    return ['src', 'url', 'path', 'href', 'filename'].some((k) => hasPrivateSegment(block?.[k]));
  }

  function shortLabel(val, max = 34) {
    const s = String(val || '').trim();
    if (!s) return '';
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function topicLabelFor(topicId, topics = []) {
    const found = (Array.isArray(topics) ? topics : []).find((t) => t && t.id === topicId);
    if (found) return found.id === 'workspace-main' && !found.name ? say('general') : found.name || found.id;
    return topicId === 'workspace-main' ? say('general') : topicId || say('general');
  }

  function matchContainerId(topicId, containers = []) {
    if (!topicId || !Array.isArray(containers)) return null;
    const hit = containers.find(
      (c) =>
        c &&
        !c.deleted_at &&
        c.role === 'container' &&
        c.kind !== 'grouping' &&
        (c.topic === topicId || c.id === topicId),
    );
    return hit ? hit.id : null;
  }

  function resolveNoteContext({
    selected,
    lens = 'dashboard',
    activeTopic = 'workspace-main',
    topics = [],
    containers = [],
    override = null,
  } = {}) {
    if (override && override.mode === 'detached') {
      return {
        mode: 'detached',
        lens: null,
        topic: activeTopic || 'workspace-main',
        targetCollection: null,
        targetId: null,
        targetLabel: null,
        containerId: null,
        label: say('unattached'),
      };
    }
    if (override && override.mode === 'manual') {
      const tId = override.topic || activeTopic || 'workspace-main';
      const lId = override.lens || lens || 'dashboard';
      const cId = override.containerId || matchContainerId(tId, containers);
      const tLbl = topicLabelFor(tId, topics);
      return {
        mode: 'screen',
        lens: lId,
        topic: tId,
        targetCollection: null,
        targetId: null,
        targetLabel: null,
        containerId: cId,
        label: tLbl || lensDisplayLabel(lId),
      };
    }
    if (selected && selected.rec && selected.rec.id) {
      const rec = selected.rec;
      const recTitle = rec.title || rec.name || rec.question || rec.term || rec.id;
      const tId = rec.topic || activeTopic || 'workspace-main';
      return {
        mode: 'record',
        lens: lens || 'dashboard',
        topic: tId,
        targetCollection: selected.collection || 'items',
        targetId: rec.id,
        targetLabel: shortLabel(recTitle, 30),
        containerId: matchContainerId(tId, containers),
        label: shortLabel(recTitle, 30),
      };
    }
    const tId = activeTopic || 'workspace-main';
    const lensName = lensDisplayLabel(lens || 'dashboard');
    const topicName = topicLabelFor(tId, topics);
    return {
      mode: 'screen',
      lens: lens || 'dashboard',
      topic: tId,
      targetCollection: null,
      targetId: null,
      targetLabel: null,
      containerId: matchContainerId(tId, containers),
      label: tId === 'workspace-main' ? lensName : `${topicName} · ${lensName}`,
    };
  }

  function formatContextChipLabel(ctx) {
    if (!ctx || ctx.mode === 'detached') return `📍 ${say('unattached')}`;
    return `📍 ${shortLabel(ctx.label || ctx.topic || ctx.lens || say('context'), 34)}`;
  }

  function parseTagsInput(raw) {
    const out = [];
    const seen = new Set();
    for (const part of String(raw || '').split(/[,\n]+/)) {
      const clean = part.trim().replace(/^#+/, '').toLowerCase();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return out;
  }

  function normalizeDataFields(rows = []) {
    const fields = {};
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const k = String(r?.key || '').trim();
        if (!k) continue;
        fields[k] = String(r?.value ?? '').trim();
      }
    } else if (rows && typeof rows === 'object') {
      for (const [k, v] of Object.entries(rows)) {
        const clean = String(k || '').trim();
        if (clean) fields[clean] = String(v ?? '');
      }
    }
    return fields;
  }

  function classifyAttachmentBlock(att) {
    if (!att || typeof att !== 'object') return null;
    const mime = String(att.mime || '').toLowerCase();
    const filename = String(att.filename || att.name || 'attachment');
    const size = Number(att.size) || 0;
    const src = typeof att.src === 'string' ? att.src : '';
    const privacyTier = att.privacy_tier || '';
    if (att.type === 'image' || mime.startsWith('image/')) {
      return {
        type: 'image',
        filename,
        alt: att.alt || filename,
        mime: mime || 'image/png',
        size,
        src,
        ...(privacyTier ? { privacy_tier: privacyTier } : {}),
      };
    }
    if (att.type === 'audio' || mime.startsWith('audio/')) {
      return {
        type: 'audio',
        filename,
        title: filename,
        mime,
        size,
        src,
        ...(privacyTier ? { privacy_tier: privacyTier } : {}),
      };
    }
    if (att.type === 'video' || mime.startsWith('video/')) {
      return {
        type: 'video',
        filename,
        title: filename,
        mime,
        size,
        src,
        ...(privacyTier ? { privacy_tier: privacyTier } : {}),
      };
    }
    return {
      type: 'file',
      filename,
      mime: mime || 'application/octet-stream',
      size,
      ...(att.path ? { path: att.path } : {}),
      ...(src ? { src } : {}),
      ...(privacyTier ? { privacy_tier: privacyTier } : {}),
    };
  }

  const makeNoteId = () => `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  function buildMixedMediaNotePayload({
    id = '',
    title = '',
    body = '',
    tags = [],
    fields = [],
    attachments = [],
    inkStrokes = [],
    context = null,
    activeZone = 'research',
  } = {}) {
    const cleanTitle = String(title || '').trim();
    const cleanBody = String(body || '').trim();
    const cleanTags = Array.isArray(tags) ? parseTagsInput(tags.join(',')) : parseTagsInput(tags);
    const cleanFields = normalizeDataFields(fields);
    const cleanStrokes = (Array.isArray(inkStrokes) ? inkStrokes : []).filter((s) => Array.isArray(s) && s.length >= 2);
    const allowedBlocks = [];
    const files = [];
    let blockedCount = 0;

    if (cleanBody) allowedBlocks.push({ type: 'rich_text', text: cleanBody });
    for (const rawAtt of Array.isArray(attachments) ? attachments : []) {
      const blk = classifyAttachmentBlock(rawAtt);
      if (!blk) continue;
      if (isMediaBlockPrivacyBlocked(blk, { activeZone }) || isMediaBlockPrivacyBlocked(rawAtt, { activeZone })) {
        blockedCount += 1;
        continue;
      }
      // A file that is kept becomes an item in the note, so the words don't name it as well.
      if (rawAtt.file) files.push(rawAtt.file);
      else allowedBlocks.push(blk);
    }
    if (Object.keys(cleanFields).length > 0) allowedBlocks.push({ type: 'data', fields: cleanFields });

    const noteId = id || makeNoteId();
    const ctx = context || {
      mode: 'screen',
      lens: 'dashboard',
      topic: 'workspace-main',
      targetId: null,
      targetCollection: null,
      containerId: null,
    };
    const fallbackTitle =
      cleanTitle ||
      shortLabel(cleanBody, 48) ||
      shortLabel(files[0]?.name, 48) ||
      say(cleanStrokes.length > 0 ? 'sketch' : 'quick');
    const nowIso = new Date().toISOString();
    const hasContent = Boolean(
      cleanTitle ||
      cleanBody ||
      files.length > 0 ||
      allowedBlocks.some((b) => b.type !== 'rich_text') ||
      cleanStrokes.length > 0,
    );

    const itemRecord = {
      id: noteId,
      topic: ctx.topic || 'workspace-main',
      kind: 'note',
      // Never a container of its own (#3169).
      role: 'element',
      name: fallbackTitle,
      note: cleanBody,
      tags: cleanTags,
      blocks: allowedBlocks,
      fields: cleanFields,
      // Kept here only: the vault refuses a drawing among the blocks, and with it the whole note.
      ink_strokes: cleanStrokes,
      context_mode: ctx.mode || 'screen',
      context_lens: ctx.lens || null,
      context_target_collection: ctx.targetCollection || null,
      context_target_id: ctx.targetId || null,
      context_target_label: ctx.targetLabel || null,
      context_container_id: ctx.containerId || null,
      captured_via: 'floating_note_composer',
      trust_status: 'not checked',
      created_at: nowIso,
      updated_at: nowIso,
      rev: 1,
    };

    return {
      itemRecord,
      blockedCount,
      hasContent,
      tags: cleanTags,
      fields: cleanFields,
      blocks: allowedBlocks,
      files,
      inkStrokes: cleanStrokes,
    };
  }

  function isNoteVisibleInZone(note, activeZone = 'research') {
    if (!note || typeof note !== 'object') return false;
    if (activeZone === 'private') return true;
    const blocks = Array.isArray(note.blocks) ? note.blocks : [];
    if (blocks.length === 0) return !isMediaBlockPrivacyBlocked(note, { activeZone });
    const nonBlocked = blocks.filter((b) => !isMediaBlockPrivacyBlocked(b, { activeZone }));
    return nonBlocked.length > 0 || Boolean(note.note || note.name);
  }

  function filterContextualNotes({
    items = [],
    lens = null,
    topic = null,
    targetId = null,
    targetCollection = null,
    activeZone = 'research',
  } = {}) {
    const list = (Array.isArray(items) ? items : []).filter(
      (it) => it && it.kind === 'note' && isNoteVisibleInZone(it, activeZone),
    );
    const matched = list.filter((it) => {
      if (targetId) {
        if (it.context_target_id !== targetId) return false;
        if (targetCollection && it.context_target_collection && it.context_target_collection !== targetCollection)
          return false;
        return true;
      }
      if (it.context_mode === 'detached') return false;
      if (lens && it.context_lens === lens) return !topic || !it.topic || it.topic === topic;
      return false;
    });
    return matched.sort((a, b) =>
      String(b.updated_at || b.created_at || b.id).localeCompare(String(a.updated_at || a.created_at || a.id)),
    );
  }

  function renderInlineNotesSection({
    doc = globalThis.document,
    notes = [],
    title = say('contextual'),
    emptyText = '',
    activeZone = 'research',
    compact = false,
    onOpenNote = null,
    onAddNote = null,
  } = {}) {
    const wrap = mk(doc, 'section', compact ? 'tk-inline-notes tk-inline-notes-compact' : 'mm-card tk-inline-notes');
    const head = mk(doc, 'div', 'tk-inline-notes-head');
    head.appendChild(mk(doc, 'span', 'tk-inline-notes-title', `✎ ${title} (${notes.length})`));
    if (typeof onAddNote === 'function') {
      const addBtn = mk(doc, 'button', 'mm-icon-btn', say('addNote'));
      addBtn.type = 'button';
      addBtn.onclick = () => onAddNote();
      head.appendChild(addBtn);
    }
    wrap.appendChild(head);
    if (notes.length === 0) {
      if (emptyText) wrap.appendChild(mk(doc, 'div', 'mm-sub', emptyText));
      return wrap;
    }
    const grid = mk(doc, 'div', compact ? 'tk-inline-notes-list' : 'tk-inline-notes-grid');
    for (const n of notes) {
      const card = mk(doc, 'button', 'tk-inline-note-chip');
      card.type = 'button';
      card.appendChild(mk(doc, 'strong', 'tk-inline-note-name', n.name || n.id));
      if (n.note) card.appendChild(mk(doc, 'span', 'mm-sub tk-inline-note-preview', shortLabel(n.note, 88)));
      const meta = mk(doc, 'span', 'tk-inline-note-meta');
      const blks = Array.isArray(n.blocks) ? n.blocks : [];
      const blocked = blks.filter((b) => isMediaBlockPrivacyBlocked(b, { activeZone })).length;
      const attachCnt = blks.filter(
        (b) => ['image', 'audio', 'video', 'file'].includes(b.type) && !isMediaBlockPrivacyBlocked(b, { activeZone }),
      ).length;
      const fieldCnt = n.fields && typeof n.fields === 'object' ? Object.keys(n.fields).length : 0;
      const inkCnt = Array.isArray(n.ink_strokes) ? n.ink_strokes.length : 0;
      if (attachCnt > 0) meta.appendChild(mk(doc, 'span', 'mm-badge', `📎 ${attachCnt}`));
      if (inkCnt > 0) meta.appendChild(mk(doc, 'span', 'mm-badge', `✒ ${inkCnt}`));
      if (fieldCnt > 0) meta.appendChild(mk(doc, 'span', 'mm-badge', `{} ${fieldCnt}`));
      if (blocked > 0) meta.appendChild(mk(doc, 'span', 'mm-badge warn', say('hidden')));
      for (const tg of Array.isArray(n.tags) ? n.tags.slice(0, 3) : [])
        meta.appendChild(mk(doc, 'span', 'mm-badge brand', `#${tg}`));
      if (meta.children.length > 0) card.appendChild(meta);
      if (typeof onOpenNote === 'function') card.onclick = () => onOpenNote(n);
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
    return wrap;
  }

  function bindDialogLightDismiss(dialogEl) {
    if (!dialogEl || 'closedBy' in dialogEl) return;
    let pressedOutside = false;
    const isOutside = (ev) => {
      const r = dialogEl.getBoundingClientRect();
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    dialogEl.addEventListener('pointerdown', (ev) => {
      pressedOutside = isOutside(ev);
    });
    dialogEl.addEventListener('pointerup', (ev) => {
      if (pressedOutside && isOutside(ev)) dialogEl.close();
    });
  }

  /** What is known of a file before it is kept. The file itself goes along, and is sent when the note is saved. */
  function describeFile(file) {
    const filename = file.name || 'attachment';
    const path = file.webkitRelativePath || '';
    const mime = String(file.type || 'application/octet-stream');
    const kind = ['image', 'audio', 'video'].find((one) => mime.startsWith(`${one}/`)) || 'file';
    return {
      type: kind,
      name: filename,
      filename,
      mime,
      size: Number(file.size) || 0,
      ...(path ? { path } : {}),
      file,
    };
  }

  function readFileAsAttachment(file) {
    return new Promise((resolve) => {
      const mime = String(file.type || 'application/octet-stream');
      const relPath = file.webkitRelativePath || '';
      const base = {
        name: file.name || 'attachment',
        filename: file.name || 'attachment',
        mime,
        size: Number(file.size) || 0,
        ...(relPath ? { path: relPath } : {}),
      };
      if (mime.startsWith('image/') && base.size <= MAX_INLINE_IMAGE_BYTES && typeof FileReader !== 'undefined') {
        const reader = new FileReader();
        reader.onload = () => resolve({ ...base, type: 'image', src: String(reader.result || '') });
        reader.onerror = () => resolve({ ...base, type: 'image', src: '' });
        reader.readAsDataURL(file);
        return;
      }
      const tooLarge = mime.startsWith('image/') && base.size > MAX_INLINE_IMAGE_BYTES;
      const kind = mime.startsWith('image/')
        ? 'image'
        : mime.startsWith('audio/')
          ? 'audio'
          : mime.startsWith('video/')
            ? 'video'
            : 'file';
      resolve({ ...base, type: kind, src: '', ...(tooLarge ? { tooLarge: true } : {}) });
    });
  }

  function createInkPad(doc, getStrokes, onChange) {
    const wrap = mk(doc, 'div', 'tk-note-ink-wrap');
    wrap.hidden = true;
    const bar = mk(doc, 'div', 'tk-note-ink-bar');
    bar.appendChild(mk(doc, 'span', 'mm-sub', say('inkTitle')));
    const undoBtn = mk(doc, 'button', 'mm-icon-btn', say('undo'));
    undoBtn.type = 'button';
    const clearBtn = mk(doc, 'button', 'mm-icon-btn', say('clear'));
    clearBtn.type = 'button';
    bar.append(undoBtn, clearBtn);

    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'tk-note-ink-pad');
    svg.setAttribute('viewBox', '0 0 360 110');
    svg.setAttribute('aria-label', say('inkPad'));
    let activePts = null;

    const redraw = () => {
      svg.textContent = '';
      const all = [...getStrokes(), ...(activePts ? [activePts] : [])];
      for (const pts of all) {
        if (!Array.isArray(pts) || pts.length < 2) continue;
        const p = doc.createElementNS(SVG_NS, 'polyline');
        p.setAttribute('points', pts.map(([x, y]) => `${x},${y}`).join(' '));
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', 'var(--tk-brand)');
        p.setAttribute('stroke-width', '2.2');
        p.setAttribute('stroke-linecap', 'round');
        svg.appendChild(p);
      }
    };
    const toSvgPt = (ev) => {
      // The pad keeps its proportions, so there can be room beside what it shows. Only the browser knows how much.
      const { a, d, e, f } = svg.getScreenCTM();
      return [Math.round((ev.clientX - e) / a), Math.round((ev.clientY - f) / d)];
    };
    svg.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      activePts = [toSvgPt(ev)];
      if (svg.setPointerCapture) svg.setPointerCapture(ev.pointerId);
      redraw();
    });
    svg.addEventListener('pointermove', (ev) => {
      if (!activePts) return;
      activePts.push(toSvgPt(ev));
      redraw();
    });
    svg.addEventListener('pointerup', () => {
      if (!activePts) return;
      const done = activePts;
      activePts = null;
      if (done.length >= 2) onChange([...getStrokes(), done]);
      redraw();
    });
    undoBtn.onclick = () => {
      onChange(getStrokes().slice(0, -1));
      redraw();
    };
    clearBtn.onclick = () => {
      onChange([]);
      redraw();
    };
    wrap.append(bar, svg);
    return { wrap, redraw };
  }

  /**
   * Stores a new note once, in the note it was made for or else in its area (#3518).
   * If that note can't take it, the area does, so that the words are never lost, and `isInArea` says so.
   * When the answer to an earlier try was lost, the note is there already, and gets the words as they are now. One that
   * someone changed since is left as it is, and these words become a note of their own.
   */
  async function saveNewNote({ itemRecord }, callTool) {
    const isStale = (err) => /^Stale save/.test(err?.message || '');
    const send = async (place) => {
      const res = await callTool('thoughtknot_app_save', { collection: 'items', record: itemRecord, ...place });
      // Beside an assistant, a refusal can come back as an answer. The words then stay in the box.
      if (res?.isError) throw new Error(res.content?.[0]?.text || 'The note was not saved.');
      return res;
    };
    const save = async (place) => {
      try {
        return await send(place);
      } catch (err) {
        if (!isStale(err)) throw err;
      }
      const { structuredContent: snap } = await callTool('thoughtknot_app_snapshot', { topic: itemRecord.topic });
      const same = (snap?.items ?? []).filter((one) => one.id === itemRecord.id);
      const stored = Math.max(0, ...same.map((one) => Number(one.rev) || 0));
      if (stored > 0 && stored <= itemRecord.rev) itemRecord.rev = stored + 1;
      else Object.assign(itemRecord, { id: makeNoteId(), rev: 1 });
      return send(place);
    };
    const parentId = itemRecord.context_container_id;
    if (!parentId) return { res: await save(), isInArea: false };
    try {
      return { res: await save({ parent_id: parentId }), isInArea: false };
    } catch {
      return { res: await save(), isInArea: true };
    }
  }

  function createFloatingNoteComposer({
    doc = globalThis.document,
    dialogEl,
    getContextInput,
    getAvailableTopics = () => [],
    getAvailableContainers = () => [],
    getActiveZone = () => 'research',
    onSave,
    onOpenAllNotes,
    onStatus = () => {},
    keeping = null,
    fileCheck = () => null,
  }) {
    if (!dialogEl) return null;
    bindDialogLightDismiss(dialogEl);

    const state = {
      contextOverride: null,
      attachments: [],
      fields: [],
      inkStrokes: [],
      inkOpen: false,
      ctxEditOpen: false,
      // The note keeps its id when a save that got no answer is sent again, so it is never saved twice.
      noteId: '',
      rev: 1,
      isSaving: false,
      /** Files that were added before the app closed. Only their names could be kept. */
      missing: [],
    };
    let form = null;
    const q = (sel) => dialogEl.querySelector(sel);
    const els = {
      ctxChip: q('#fnContextChip'),
      ctxEditor: q('#fnContextEditor'),
      ctxTopicSel: q('#fnContextTopicSelect'),
      ctxLensSel: q('#fnContextLensSelect'),
      ctxApplyBtn: q('#fnContextApplyBtn'),
      ctxDetachBtn: q('#fnContextDetachBtn'),
      ctxAutoBtn: q('#fnContextAutoBtn'),
      title: q('#fnTitleInput'),
      body: q('#fnBodyInput'),
      tags: q('#fnTagsInput'),
      fileInput: q('#fnFileInput'),
      btnAttach: q('#fnAttachBtn'),
      btnInk: q('#fnInkToggleBtn'),
      btnAddField: q('#fnAddFieldBtn'),
      attachList: q('#fnAttachmentsList'),
      fieldsList: q('#fnFieldsList'),
      inkSlot: q('#fnInkSlot'),
      feedback: q('#fnFeedback'),
      btnSave: q('#fnSaveBtn'),
      btnExpand: q('#fnExpandAllNotesBtn'),
      btnClose: q('#fnCloseBtn'),
    };

    const currentCtx = () => {
      const inp = typeof getContextInput === 'function' ? getContextInput() : {};
      return resolveNoteContext({
        ...inp,
        topics: getAvailableTopics(),
        containers: getAvailableContainers(),
        override: state.contextOverride,
      });
    };

    /** Where the note was started, which is not where the user is when it is opened again. */
    const contextToKeep = () => {
      const { mode, topic, lens, containerId } = currentCtx();
      if (state.contextOverride) return state.contextOverride;
      return mode === 'detached' ? { mode } : { mode: 'manual', topic, lens, containerId };
    };

    const setFeedback = (msg, isWarn = false) => {
      if (!els.feedback) return;
      els.feedback.textContent = msg || '';
      els.feedback.hidden = !msg;
      els.feedback.className = isWarn ? 'mm-badge warn' : 'mm-sub';
    };

    const syncCtxChip = () => {
      const ctx = currentCtx();
      if (els.ctxChip) els.ctxChip.textContent = formatContextChipLabel(ctx);
      if (els.ctxEditor) els.ctxEditor.hidden = !state.ctxEditOpen;
    };

    const syncCtxOptions = () => {
      if (els.ctxTopicSel) {
        els.ctxTopicSel.textContent = '';
        for (const t of getAvailableTopics()) {
          const o = mk(doc, 'option', '', topicLabelFor(t.id, [t]));
          o.value = t.id;
          els.ctxTopicSel.appendChild(o);
        }
        if (els.ctxTopicSel.children.length === 0) {
          const o = mk(doc, 'option', '', say('general'));
          o.value = 'workspace-main';
          els.ctxTopicSel.appendChild(o);
        }
        els.ctxTopicSel.value = currentCtx().topic || 'workspace-main';
      }
      if (els.ctxLensSel) {
        els.ctxLensSel.textContent = '';
        for (const [k, v] of Object.entries(getLensLabels())) {
          const o = mk(doc, 'option', '', v);
          o.value = k;
          els.ctxLensSel.appendChild(o);
        }
        els.ctxLensSel.value = currentCtx().lens || 'dashboard';
      }
    };

    const renderAttachments = () => {
      if (!els.attachList) return;
      els.attachList.textContent = '';
      els.attachList.hidden = state.attachments.length === 0;
      const activeZone = getActiveZone();
      state.attachments.forEach((att, idx) => {
        const blocked = isMediaBlockPrivacyBlocked(att, { activeZone });
        const chip = mk(doc, 'span', `mm-badge${blocked ? ' warn' : ''}`);
        const sizeKb = att.size ? ` · ${say('kb', { size: Math.max(1, Math.round(att.size / 1024)) })}` : '';
        chip.appendChild(
          doc.createTextNode(
            `${blocked ? '🔒 ' : '📎 '}${shortLabel(att.filename || att.name, 26)}${sizeKb}${blocked ? ` ${say('blocked')}` : ''} `,
          ),
        );
        const rm = mk(doc, 'button', 'tk-fn-chip-rm', '×');
        rm.type = 'button';
        rm.setAttribute('aria-label', say('remove', { name: att.filename || say('attachment') }));
        rm.onclick = () => {
          state.attachments.splice(idx, 1);
          renderAttachments();
          form?.typed();
        };
        chip.appendChild(rm);
        els.attachList.appendChild(chip);
      });
    };

    const renderFields = () => {
      if (!els.fieldsList) return;
      els.fieldsList.textContent = '';
      els.fieldsList.hidden = state.fields.length === 0;
      state.fields.forEach((row, idx) => {
        const line = mk(doc, 'div', 'tk-fn-field-row');
        const kInp = mk(doc, 'input');
        kInp.type = 'text';
        kInp.placeholder = say('fieldName');
        kInp.value = row.key;
        kInp.setAttribute('aria-label', say('fieldName'));
        kInp.oninput = () => {
          row.key = kInp.value;
          form?.typed();
        };
        const vInp = mk(doc, 'input');
        vInp.type = 'text';
        vInp.placeholder = say('value');
        vInp.value = row.value;
        vInp.setAttribute('aria-label', say('fieldValue'));
        vInp.oninput = () => {
          row.value = vInp.value;
          form?.typed();
        };
        const rm = mk(doc, 'button', 'mm-icon-btn', '×');
        rm.type = 'button';
        rm.setAttribute('aria-label', say('removeField'));
        rm.onclick = () => {
          state.fields.splice(idx, 1);
          renderFields();
          form?.typed();
        };
        line.append(kInp, vInp, rm);
        els.fieldsList.appendChild(line);
      });
    };

    const inkPad = createInkPad(
      doc,
      () => state.inkStrokes,
      (next) => {
        state.inkStrokes = next;
        form?.typed();
        if (els.btnInk) els.btnInk.classList.toggle('active', state.inkOpen || next.length > 0);
      },
    );
    if (els.inkSlot) els.inkSlot.appendChild(inkPad.wrap);

    const ingestFiles = async (fileList) => {
      const files = [...(fileList || [])];
      if (files.length === 0 || state.isSaving) return;
      const activeZone = getActiveZone();
      let blocked = 0;
      let oversized = 0;
      const refused = [];
      // Only ThoughtKnot itself can keep files. An assistant's window can still put a small picture in the words.
      const whyNot = fileCheck();
      const canKeep = Boolean(whyNot);
      for (const f of files) {
        const att = canKeep ? describeFile(f) : await readFileAsAttachment(f);
        const why = whyNot?.(f);
        if (why) {
          refused.push(why);
          continue;
        }
        if (!canKeep && !att.src) {
          oversized += 1;
          continue;
        }
        if (isMediaBlockPrivacyBlocked(att, { activeZone })) blocked += 1;
        state.attachments.push(att);
      }
      renderAttachments();
      form?.typed();
      if (oversized > 0) {
        setFeedback(say('tooBig', { count: oversized, size: MAX_INLINE_IMAGE_BYTES / 1024 }), true);
      } else if (refused.length > 0) {
        setFeedback(refused.join(' '), true);
      } else if (blocked > 0) {
        setFeedback(say('flagged', { count: blocked }), true);
      }
    };

    const resetForm = () => {
      state.contextOverride = null;
      state.attachments = [];
      state.fields = [];
      state.inkStrokes = [];
      state.inkOpen = false;
      state.ctxEditOpen = false;
      state.noteId = '';
      state.rev = 1;
      state.missing = [];
      if (els.title) els.title.value = '';
      if (els.body) els.body.value = '';
      if (els.tags) els.tags.value = '';
      if (els.fileInput) els.fileInput.value = '';
      inkPad.wrap.hidden = true;
      inkPad.redraw();
      if (els.btnInk) els.btnInk.classList.remove('active');
      renderAttachments();
      renderFields();
      setFeedback('');
    };

    /** A large file takes a while. Until it is there nothing can be typed or added, because the box is emptied then. */
    const lock = (isOn) => {
      state.isSaving = isOn;
      const typed = [
        els.title,
        els.body,
        els.tags,
        els.btnAttach,
        els.btnInk,
        els.btnAddField,
        els.ctxChip,
        els.btnSave,
      ];
      for (const one of typed) if (one) one.disabled = isOn;
      for (const one of [els.attachList, els.fieldsList, els.inkSlot, els.ctxEditor]) if (one) one.inert = isOn;
      if (isOn) setFeedback(say('saving'));
    };

    const readPayload = () =>
      buildMixedMediaNotePayload({
        id: state.noteId,
        title: els.title?.value || '',
        body: els.body?.value || '',
        tags: els.tags?.value || '',
        fields: state.fields,
        attachments: state.attachments,
        inkStrokes: state.inkStrokes,
        context: currentCtx(),
        activeZone: getActiveZone(),
      });

    const aboutMissing = () => (state.missing.length > 0 ? say('addAgain', { files: state.missing.join(', ') }) : '');

    /** With more than one workspace, the user hears where a new note went (spaces-copy.js). */
    const tellSaved = (id) => {
      const { CustomEvent: Event } = globalThis;
      if (Event && getActiveZone() !== 'private') doc.dispatchEvent?.(new Event('tk-note-saved', { detail: { id } }));
    };

    const send = async () => {
      state.noteId ||= makeNoteId();
      const payload = readPayload();
      const { itemRecord } = payload;
      itemRecord.rev = state.rev;
      let failed;
      lock(true);
      try {
        ({ failed = [] } = (await onSave?.(payload)) || {});
      } catch (err) {
        setFeedback('');
        throw err;
      } finally {
        // The next try goes to the same note.
        Object.assign(state, { noteId: itemRecord.id, rev: itemRecord.rev });
        lock(false);
      }
      if (payload.blockedCount > 0) {
        onStatus(say('savedWithout', { count: payload.blockedCount }));
      }
      resetForm();
      form?.restart();
      // The note is there and a file is not, so this stays until the user has read it.
      if (failed.length > 0) {
        const words = say('notAllFiles', { reasons: failed.join(' ') });
        if (!dialogEl.open) onStatus(words);
        return setFeedback(words, true);
      }
      if (dialogEl.open) dialogEl.close('saved');
      tellSaved(itemRecord.id);
    };

    const handleSave = async () => {
      if (state.isSaving) return;
      if (!readPayload().hasContent) {
        setFeedback(say('empty'), true);
        return;
      }
      try {
        await (form ? form.save() : send());
      } catch (err) {
        const words = say('notSaved', { reason: err?.message || err });
        setFeedback(words, true);
        // Everything is still in the box, and only this says so to someone who has closed it.
        if (!dialogEl.open) onStatus(`${words} ${say('stillHere')}`);
      }
    };

    /** What the note holds besides its words, as plain data. Where it belongs only matters once there is something in it. */
    const extra = {
      read: () => {
        const { fields, inkStrokes, rev } = state;
        // A file itself can't be kept with the words, only its name.
        const attachments = state.attachments.filter((one) => !one.file);
        const added = state.attachments.filter((one) => one.file).map((one) => one.filename);
        const missing = [...new Set([...state.missing, ...added])];
        const hasWords = [els.title, els.body, els.tags].some((box) => box?.value);
        if (!hasWords && ![fields, state.attachments, inkStrokes, missing].some((list) => list.length > 0)) return null;
        // Known before the first try, so that a try the app did not live to see the end of is not made twice.
        state.noteId ||= makeNoteId();
        return {
          fields,
          attachments,
          missing,
          inkStrokes,
          noteId: state.noteId,
          rev,
          contextOverride: contextToKeep(),
        };
      },
      write: (kept) => {
        const { fields = [], attachments = [], inkStrokes = [], noteId = '', rev = 1, missing = [] } = kept ?? {};
        Object.assign(state, { fields, attachments, inkStrokes, noteId, rev, missing });
        state.contextOverride = kept?.contextOverride ?? null;
        state.inkOpen = inkStrokes.length > 0;
        inkPad.wrap.hidden = !state.inkOpen;
        inkPad.redraw();
        renderAttachments();
        renderFields();
        syncCtxChip();
        // It must not be saved by itself without them.
        return missing.length === 0;
      },
    };
    const words = [
      { key: 'title', label: say('title'), control: els.title },
      { key: 'body', label: say('note'), control: els.body },
      { key: 'tags', label: say('tags'), control: els.tags },
    ].filter((one) => one.control);
    const host = q('.tk-fn-body');
    if (keeping && host) {
      form = keeping.forms.open({
        name: 'new-note',
        title: say('newNote'),
        host,
        fields: words,
        extra,
        isNew: true,
        save: send,
        isShown: () => Boolean(dialogEl.open),
      });
      q('.tk-fn-head-left')?.append(keeping.makeSign());
    }

    if (els.ctxChip)
      els.ctxChip.onclick = () => {
        state.ctxEditOpen = !state.ctxEditOpen;
        syncCtxOptions();
        syncCtxChip();
      };
    if (els.ctxApplyBtn)
      els.ctxApplyBtn.onclick = () => {
        state.contextOverride = { mode: 'manual', topic: els.ctxTopicSel?.value, lens: els.ctxLensSel?.value };
        state.ctxEditOpen = false;
        syncCtxChip();
      };
    if (els.ctxDetachBtn)
      els.ctxDetachBtn.onclick = () => {
        state.contextOverride = { mode: 'detached' };
        state.ctxEditOpen = false;
        syncCtxChip();
      };
    if (els.ctxAutoBtn)
      els.ctxAutoBtn.onclick = () => {
        state.contextOverride = null;
        state.ctxEditOpen = false;
        syncCtxChip();
      };
    if (els.btnAttach && els.fileInput) els.btnAttach.onclick = () => els.fileInput.click();
    if (els.fileInput) els.fileInput.onchange = () => void ingestFiles(els.fileInput.files);
    if (els.btnInk)
      els.btnInk.onclick = () => {
        state.inkOpen = !state.inkOpen;
        inkPad.wrap.hidden = !state.inkOpen;
        els.btnInk.classList.toggle('active', state.inkOpen || state.inkStrokes.length > 0);
      };
    if (els.btnAddField)
      els.btnAddField.onclick = () => {
        state.fields.push({ key: '', value: '' });
        renderFields();
      };
    if (els.btnSave) els.btnSave.onclick = () => void handleSave();
    if (els.btnClose) els.btnClose.onclick = () => dialogEl.close('cancel');
    if (els.btnExpand)
      els.btnExpand.onclick = () => {
        dialogEl.close('expand');
        onOpenAllNotes?.();
      };

    dialogEl.addEventListener('keydown', (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
        ev.preventDefault();
        void handleSave();
      }
    });
    if (els.body) {
      els.body.addEventListener('paste', (ev) => {
        const files = [...(ev.clipboardData?.files || [])];
        if (files.length > 0) void ingestFiles(files);
      });
    }
    dialogEl.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      dialogEl.classList.add('is-dragover');
    });
    dialogEl.addEventListener('dragleave', () => dialogEl.classList.remove('is-dragover'));
    dialogEl.addEventListener('drop', (ev) => {
      ev.preventDefault();
      dialogEl.classList.remove('is-dragover');
      if (ev.dataTransfer?.files?.length) void ingestFiles(ev.dataTransfer.files);
    });
    dialogEl.addEventListener('close', () => {
      dialogEl.returnValue = '';
    });

    return {
      open: (overrideInput = null) => {
        // What is still in it was started somewhere, and stays there.
        if (!state.isSaving) {
          if (!form || extra.read() === null) state.contextOverride = overrideInput || null;
          state.ctxEditOpen = false;
          syncCtxOptions();
          syncCtxChip();
          setFeedback(aboutMissing(), true);
        }
        if (!dialogEl.open && typeof dialogEl.showModal === 'function') dialogEl.showModal();
        els.body?.focus?.();
      },
      close: () => {
        if (dialogEl.open) dialogEl.close('cancel');
      },
      isOpen: () => Boolean(dialogEl.open),
    };
  }

  window.__TK_FLOATING_NOTE__ = {
    isMediaBlockPrivacyBlocked,
    resolveNoteContext,
    formatContextChipLabel,
    parseTagsInput,
    normalizeDataFields,
    buildMixedMediaNotePayload,
    createInkPad,
    saveNewNote,
    filterContextualNotes,
    renderInlineNotesSection,
    createFloatingNoteComposer,
  };
})();
