// ThoughtKnot References Library UI (shared evidence layer for Research + Planning).
// Zero innerHTML; plain-language cards, filter bar, usage backlinks, inline capture, and citation linking.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmReferences', {
    pdfs: 'PDFs',
    titleEG: 'Title (e.g. Oct Bank Statement)',
    bankStatement: 'Bank Statement',
    email: 'Email',
    invoice: 'Invoice',
    quote: 'Quote',
    taxAtoStatement: 'Tax / ATO Statement',
    utilityStatement: 'Utility Statement',
    pdfDocument: 'PDF Document',
    otherReference: 'Other Reference',
    issuerSenderOptional: 'Issuer / Sender (optional)',
    pasteEmailText: 'Paste email text, statement lines, or key excerpt…',
    saveReferenceNot: 'Save Reference (not checked)',
    cancel: 'Cancel',
    capturedReferenceInto: 'Captured reference into shared sources/ library (trust_status="not checked").',
    captureReference: 'Capture Reference',
    title: 'Title',
    type: 'Type',
    issuer: 'Issuer',
    date: 'Date',
    text: 'Text',
    referenceCaptureFailed: 'Reference capture failed: {why}',
    whyReferenceApplies: 'Why this reference applies (optional)',
    linkCitation: 'Link Citation',
    linkedSources: 'Linked sources/{id} to {targetCollection}/{targetId}.',
    citationLinkFailed: 'Citation link failed: {why}',
    whatShow: 'What to show',
    myReferences: 'My References',
    securityList: 'Security list',
    restore: 'Restore',
    restoredYourReferences: 'Restored to your References.',
    couldNotRestore: 'Could not restore it: {why}',
    sharedReferencesLibrary: '📚 Shared References Library',
    immutableEmailsPdfs:
      'Immutable emails, PDFs, and statements stored once and drawn on by both Research and Planning.',
    captureReference2: '+ Capture Reference',
    totalReferences: 'Total References',
    official: 'Official',
    notChecked: 'Not Checked',
    citedResearch: 'Cited in Research',
    citedPlanning: 'Cited in Planning',
    searchStatementsIssuers: 'Search statements, issuers, emails…',
    allTypes: 'All Types',
    emails: 'Emails',
    statements: 'Statements',
    invoicesTax: 'Invoices / Tax',
    allUsage: 'All Usage',
    usedResearch: 'Used in Research',
    usedPlanning: 'Used in Planning',
    uncited: 'Uncited',
    archived: 'Archived',
    noReferencesMatch:
      'No references match these filters yet. Drop PDFs/EMLs/CSVs into research/inbox/, pull from Fastmail, or click "+ Capture Reference".',
    reference: 'Reference',
    issuerDate: 'Issuer & Date',
    drawn: 'Drawn On By',
    trust: 'Trust',
    action: 'Action',
    research: '🔬 Research ({count})',
    planning: '🎯 Planning ({count})',
    notChecked2: 'not checked',
    cite: 'Cite',
    sharedReferencesLibrary2: 'Shared references library',
  });
  const { choiceName } = window.__TK_WORDS__.names;

  const RESEARCH_COLS = new Set(['items', 'questions', 'decisions', 'plans', 'pages']);
  const PLANNING_COLS = new Set([
    'goals',
    'outcomes',
    'strategic_goals',
    'outcome_specs',
    'now',
    'schedule',
    'recurring_items',
    'spend_ongoing',
    'spend_one_off',
    'assets',
    'contracts',
    'people',
    'risks',
    'issues',
    'situations',
  ]);

  const refState = {
    query: '',
    typeFilter: 'all',
    usageFilter: 'all',
    showCaptureForm: false,
    linkingRefId: null,
    showList: false,
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function refTypeOf(src) {
    return String(
      src?.ref_type ||
        src?.properties?.reference?.ref_type ||
        src?.properties?.intake?.kind ||
        src?.kind ||
        'reference',
    );
  }

  function refMetaOf(src) {
    const r = src?.properties?.reference || {};
    return {
      issuer: src?.issuer || r.issuer || '',
      doc_date: src?.doc_date || r.doc_date || '',
      period_start: src?.period_start || r.period_start || '',
      period_end: src?.period_end || r.period_end || '',
    };
  }

  function typeBucket(refType) {
    const t = String(refType || '').toLowerCase();
    if (t.includes('email')) return 'email';
    if (t.includes('pdf')) return 'pdf';
    if (t.includes('statement') || t.includes('super')) return 'statement';
    if (t.includes('invoice') || t.includes('quote') || t.includes('tax')) return 'invoice';
    return 'other';
  }

  function summariseReferenceUsage(sources, relations) {
    const map = new Map();
    for (const s of Array.isArray(sources) ? sources : []) {
      if (s && s.id) map.set(s.id, { research: [], planning: [] });
    }
    for (const rel of Array.isArray(relations) ? relations : []) {
      if (!rel) continue;
      const to = String(rel.to || '');
      const from = String(rel.from || '');
      let refId = null;
      let other = null;
      if (to.startsWith('sources/')) {
        refId = to.slice('sources/'.length);
        other = from;
      } else if (from.startsWith('sources/')) {
        refId = from.slice('sources/'.length);
        other = to;
      }
      if (!refId || !other) continue;
      if (!map.has(refId)) map.set(refId, { research: [], planning: [] });
      const [col, recId] = other.split('/');
      if (!col || !recId) continue;
      const bucket = map.get(refId);
      const entry = { collection: col, id: recId, relationId: rel.id, spanId: rel.properties?.span_id || null };
      if (RESEARCH_COLS.has(col)) bucket.research.push(entry);
      else if (PLANNING_COLS.has(col)) bucket.planning.push(entry);
    }
    return map;
  }

  function renderCaptureForm({ activeTopic, callTool, onSnapshot, setStatus, onRerender }) {
    const box = mk('form', 'mm-card');
    box.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;background:var(--tk-well);';
    const titleInp = mk('input');
    titleInp.placeholder = say('titleEG');
    titleInp.required = true;
    const typeSel = mk('select');
    for (const [val, lbl] of [
      ['bank_statement', say('bankStatement')],
      ['email', say('email')],
      ['invoice', say('invoice')],
      ['quote', say('quote')],
      ['tax_statement', say('taxAtoStatement')],
      ['utility_statement', say('utilityStatement')],
      ['pdf_document', say('pdfDocument')],
      ['reference', say('otherReference')],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      typeSel.appendChild(o);
    }
    const issuerInp = mk('input');
    issuerInp.placeholder = say('issuerSenderOptional');
    const dateInp = mk('input');
    dateInp.type = 'date';
    const bodyArea = mk('textarea');
    bodyArea.rows = 4;
    bodyArea.placeholder = say('pasteEmailText');
    bodyArea.style.gridColumn = '1 / -1';
    bodyArea.required = true;

    const actions = mk('div', 'mm-icon-group');
    actions.style.gridColumn = '1 / -1';
    const saveBtn = mk('button', 'mm-icon-btn active', say('saveReferenceNot'));
    saveBtn.type = 'submit';
    const cancelBtn = mk('button', 'mm-icon-btn', say('cancel'));
    cancelBtn.type = 'button';
    let forgetForm = () => {};
    cancelBtn.onclick = () => {
      forgetForm();
      refState.showCaptureForm = false;
      onRerender();
    };
    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);

    box.appendChild(titleInp);
    box.appendChild(typeSel);
    box.appendChild(issuerInp);
    box.appendChild(dateInp);
    box.appendChild(bodyArea);
    box.appendChild(actions);

    const capture = async ({ hasMore = () => false } = {}) => {
      await callTool('thoughtknot_capture_reference', {
        topic: activeTopic || 'workspace-main',
        title: titleInp.value.trim(),
        refType: typeSel.value,
        issuer: issuerInp.value.trim() || undefined,
        docDate: dateInp.value || undefined,
        bodyText: bodyArea.value,
      });
      // Words that came while it was being saved stay on the screen.
      refState.showCaptureForm = hasMore();
      await onSnapshot();
      setStatus(say('capturedReferenceInto'));
    };
    const form = window.__TK_FORMS__?.open({
      name: 'reference',
      title: say('captureReference'),
      host: box,
      fields: [
        { key: 'title', label: say('title'), control: titleInp },
        { key: 'type', label: say('type'), control: typeSel },
        { key: 'issuer', label: say('issuer'), control: issuerInp },
        { key: 'date', label: say('date'), control: dateInp },
        { key: 'body', label: say('text'), control: bodyArea },
      ],
      isNew: true,
      save: capture,
    });
    forgetForm = () => form?.forget();
    box.onsubmit = async (ev) => {
      ev.preventDefault();
      saveBtn.disabled = true;
      try {
        await (form ? form.save() : capture());
      } catch (err) {
        setStatus(say('referenceCaptureFailed', { why: err?.message || err }));
      } finally {
        saveBtn.disabled = false;
      }
    };
    return box;
  }

  function renderCiteBar(src, { targets, callTool, onSnapshot, setStatus, onRerender }) {
    const row = mk('div', 'mm-icon-group');
    row.style.cssText =
      'margin-top:8px;padding:8px;border-radius:calc(8px * var(--tk-corner, 1));background:var(--tk-well);';
    const sel = mk('select');
    for (const t of targets) {
      const o = mk('option', '', `${t.domain === 'research' ? '🔬' : '🎯'} ${t.collection}: ${t.label}`);
      o.value = `${t.collection}/${t.id}`;
      sel.appendChild(o);
    }
    const whyInp = mk('input');
    whyInp.placeholder = say('whyReferenceApplies');
    whyInp.style.minWidth = '180px';
    const goBtn = mk('button', 'mm-icon-btn active', say('linkCitation'));
    goBtn.type = 'button';
    goBtn.disabled = targets.length === 0;
    goBtn.onclick = async () => {
      if (!sel.value) return;
      const [targetCollection, targetId] = sel.value.split('/');
      goBtn.disabled = true;
      try {
        await callTool('thoughtknot_cite_reference', {
          referenceId: src.id,
          targetCollection,
          targetId,
          spanId: Array.isArray(src.spans) && src.spans[0] ? src.spans[0].span_id : undefined,
          why: whyInp.value.trim() || undefined,
        });
        refState.linkingRefId = null;
        await onSnapshot();
        setStatus(say('linkedSources', { id: src.id, targetCollection, targetId }));
      } catch (err) {
        setStatus(say('citationLinkFailed', { why: err?.message || err }));
      } finally {
        goBtn.disabled = false;
      }
    };
    const cancelBtn = mk('button', 'mm-icon-btn', '✕');
    cancelBtn.type = 'button';
    cancelBtn.onclick = () => {
      refState.linkingRefId = null;
      onRerender();
    };
    row.appendChild(sel);
    row.appendChild(whyInp);
    row.appendChild(goBtn);
    row.appendChild(cancelBtn);
    return row;
  }

  function collectLinkableTargets({ items, questions, decisions, goals, contracts, risks, spendOngoing }) {
    const out = [];
    const pushList = (col, domain, list) => {
      for (const r of Array.isArray(list) ? list : []) {
        if (!r || !r.id) continue;
        out.push({
          collection: col,
          id: r.id,
          domain,
          label: String(r.title || r.name || r.question || r.id).slice(0, 60),
        });
      }
    };
    pushList('items', 'research', items);
    pushList('questions', 'research', questions);
    pushList('decisions', 'research', decisions);
    pushList('goals', 'planning', goals);
    pushList('contracts', 'planning', contracts);
    pushList('spend_ongoing', 'planning', spendOngoing);
    pushList('risks', 'planning', risks);
    return out;
  }

  const isArchived = (src) => src?.classification?.status === 'archived';

  /** Switches between the saved References and the downloaded security list. */
  function renderViewSwitch(ctx) {
    const row = mk('div', 'mm-icon-group');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', say('whatShow'));
    for (const [showList, label] of [
      [false, say('myReferences')],
      [true, say('securityList')],
    ]) {
      const on = refState.showList === showList;
      const b = mk('button', 'mm-icon-btn' + (on ? ' active' : ''), label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(on));
      b.onclick = () => {
        refState.showList = showList;
        ctx.onRerender();
      };
      row.appendChild(b);
    }
    return row;
  }

  function renderRestoreButton(src, ctx) {
    const btn = mk('button', 'mm-icon-btn', say('restore'));
    btn.type = 'button';
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await ctx.callTool('thoughtknot_list_action', { action: 'restore', referenceId: src.id });
        await ctx.onSnapshot();
        ctx.setStatus(say('restoredYourReferences'));
      } catch (err) {
        ctx.setStatus(say('couldNotRestore', { why: err?.message || err }));
        btn.disabled = false;
      }
    };
    return btn;
  }

  function renderReferencesLens(root, ctx) {
    const everySource = Array.isArray(ctx.sources) ? ctx.sources : [];
    const showArchived = refState.usageFilter === 'archived';
    const sources = everySource.filter((s) => !isArchived(s));
    const relations = Array.isArray(ctx.relations) ? ctx.relations : [];
    const usageMap = summariseReferenceUsage(sources, relations);
    const targets = collectLinkableTargets(ctx);

    let officialCount = 0;
    let researchCited = 0;
    let planningCited = 0;
    for (const s of sources) {
      if ((s.trust_status || s.status) === 'official') officialCount += 1;
      const u = usageMap.get(s.id) || { research: [], planning: [] };
      if (u.research.length > 0) researchCited += 1;
      if (u.planning.length > 0) planningCited += 1;
    }

    const wrap = mk('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:14px;';

    if (window.__TK_FEEDS__) {
      wrap.appendChild(renderViewSwitch(ctx));
      if (refState.showList) {
        root.appendChild(wrap);
        window.__TK_FEEDS__.renderSecurityList(wrap, ctx);
        return;
      }
    }

    // Header + KPI wells
    const headCard = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const titleBox = mk('div');
    titleBox.appendChild(mk('h2', '', say('sharedReferencesLibrary')));
    titleBox.appendChild(mk('div', 'mm-sub', say('immutableEmailsPdfs')));
    head.appendChild(titleBox);
    const capBtn = mk('button', 'mm-icon-btn active', say('captureReference2'));
    capBtn.type = 'button';
    capBtn.onclick = () => {
      refState.showCaptureForm = !refState.showCaptureForm;
      ctx.onRerender();
    };
    head.appendChild(capBtn);
    headCard.appendChild(head);

    const wells = mk('div', 'mm-wells');
    for (const [lbl, val] of [
      [say('totalReferences'), sources.length],
      [say('official'), officialCount],
      [say('notChecked'), sources.length - officialCount],
      [say('citedResearch'), researchCited],
      [say('citedPlanning'), planningCited],
    ]) {
      const w = mk('div', 'mm-well');
      w.appendChild(mk('div', 'mm-micro', lbl));
      w.appendChild(mk('div', 'mm-kpi-val', val));
      wells.appendChild(w);
    }
    headCard.appendChild(wells);
    wrap.appendChild(headCard);

    if (refState.showCaptureForm) {
      wrap.appendChild(renderCaptureForm(ctx));
    }

    // Filter toolbar + table card
    const listCard = mk('section', 'mm-card');
    const bar = mk('div', 'mm-icon-group');
    bar.style.marginBottom = '12px';
    const qInp = mk('input');
    qInp.type = 'search';
    qInp.dataset.tkSearchId = 'references-search';
    qInp.placeholder = say('searchStatementsIssuers');
    qInp.value = refState.query;
    qInp.oninput = () => {
      refState.query = qInp.value;
      ctx.onRerender();
    };
    bar.appendChild(qInp);

    for (const [key, lbl] of [
      ['all', say('allTypes')],
      ['email', say('emails')],
      ['pdf', say('pdfs')],
      ['statement', say('statements')],
      ['invoice', say('invoicesTax')],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (refState.typeFilter === key ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        refState.typeFilter = key;
        ctx.onRerender();
      };
      bar.appendChild(b);
    }

    const useSel = mk('select');
    for (const [val, lbl] of [
      ['all', say('allUsage')],
      ['research', say('usedResearch')],
      ['planning', say('usedPlanning')],
      ['uncited', say('uncited')],
      ['archived', say('archived')],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = refState.usageFilter === val;
      useSel.appendChild(o);
    }
    useSel.onchange = () => {
      refState.usageFilter = useSel.value;
      ctx.onRerender();
    };
    bar.appendChild(useSel);
    listCard.appendChild(bar);

    const qLower = refState.query.trim().toLowerCase();
    const filtered = (showArchived ? everySource.filter(isArchived) : sources).filter((s) => {
      const rType = refTypeOf(s);
      if (refState.typeFilter !== 'all' && typeBucket(rType) !== refState.typeFilter) return false;
      const u = usageMap.get(s.id) || { research: [], planning: [] };
      if (refState.usageFilter === 'research' && u.research.length === 0) return false;
      if (refState.usageFilter === 'planning' && u.planning.length === 0) return false;
      if (refState.usageFilter === 'uncited' && u.research.length + u.planning.length > 0) return false;
      if (qLower) {
        const rMeta = refMetaOf(s);
        const hay = [
          s.title,
          s.name,
          s.id,
          rType,
          rMeta.issuer,
          rMeta.doc_date,
          s.properties?.intake?.original_filename,
          s.note,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      listCard.appendChild(mk('p', 'mm-sub', say('noReferencesMatch')));
      wrap.appendChild(listCard);
      root.appendChild(wrap);
      return;
    }

    const tbl = mk('table', 'mm-table');
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const h of [say('reference'), say('type'), say('issuerDate'), say('drawn'), say('trust'), say('action')]) {
      hr.appendChild(mk('th', '', h));
    }
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const s of filtered) {
      const tr = document.createElement('tr');
      const rMeta = refMetaOf(s);
      const iMeta = s.properties?.intake || {};
      const u = usageMap.get(s.id) || { research: [], planning: [] };
      const spansCount = Array.isArray(s.spans) ? s.spans.length : 0;

      const tdTitle = document.createElement('td');
      const titleLink = mk('button', 'mm-icon-btn', s.title || s.name || s.id);
      titleLink.type = 'button';
      titleLink.onclick = () => ctx.onSelect('sources', s);
      tdTitle.appendChild(titleLink);
      const subParts = [iMeta.original_filename, spansCount ? `${spansCount} span(s)` : null].filter(Boolean);
      if (subParts.length) tdTitle.appendChild(mk('div', 'mm-sub', subParts.join(' · ')));
      if (refState.linkingRefId === s.id) {
        tdTitle.appendChild(renderCiteBar(s, { ...ctx, targets }));
      }
      tr.appendChild(tdTitle);

      const tdType = document.createElement('td');
      tdType.appendChild(mk('span', 'mm-badge', refTypeOf(s).replace(/_/g, ' ')));
      tr.appendChild(tdType);

      const tdIssuer = document.createElement('td');
      tdIssuer.appendChild(mk('div', '', rMeta.issuer || '—'));
      const dateTxt =
        rMeta.period_start && rMeta.period_end ? `${rMeta.period_start} → ${rMeta.period_end}` : rMeta.doc_date || '';
      if (dateTxt) tdIssuer.appendChild(mk('div', 'mm-sub', dateTxt));
      tr.appendChild(tdIssuer);

      const tdUsage = document.createElement('td');
      const chips = mk('div', 'mm-icon-group');
      if (u.research.length > 0)
        chips.appendChild(mk('span', 'mm-badge brand', say('research', { count: u.research.length })));
      if (u.planning.length > 0)
        chips.appendChild(mk('span', 'mm-badge ok', say('planning', { count: u.planning.length })));
      if (u.research.length === 0 && u.planning.length === 0) chips.appendChild(mk('span', 'mm-sub', say('uncited')));
      tdUsage.appendChild(chips);
      tr.appendChild(tdUsage);

      const tdTrust = document.createElement('td');
      const tVal = s.trust_status || s.status || say('notChecked2');
      tdTrust.appendChild(mk('span', 'mm-badge ' + (tVal === 'official' ? 'ok' : 'warn'), choiceName(tVal)));
      tr.appendChild(tdTrust);

      const tdAct = document.createElement('td');
      const citeBtn = mk('button', 'mm-icon-btn', say('cite'));
      citeBtn.type = 'button';
      citeBtn.onclick = () => {
        refState.linkingRefId = refState.linkingRefId === s.id ? null : s.id;
        ctx.onRerender();
      };
      tdAct.appendChild(showArchived ? renderRestoreButton(s, ctx) : citeBtn);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    const tScroll = mk('div', 'mm-table-scroll');
    tScroll.tabIndex = 0;
    tScroll.setAttribute('role', 'region');
    tScroll.setAttribute('aria-label', say('sharedReferencesLibrary2'));
    tScroll.appendChild(tbl);
    listCard.appendChild(tScroll);
    wrap.appendChild(listCard);
    root.appendChild(wrap);
  }

  window.__TK_REFERENCES__ = {
    renderReferencesLens,
    summariseReferenceUsage,
    showForm: () => (refState.showCaptureForm = true),
  };
})();
