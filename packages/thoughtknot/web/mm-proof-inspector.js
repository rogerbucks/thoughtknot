// Pass 3 (1:1 Port): 3-Mode Escalating ∑ Proof Inspector (Peek -> Resizable Drawer -> Full 2-Pane Tree).
// Strictly uses subtle superscript ∑ in ArbuxMono (never fx, so it never collides with FX Rate).
// Zero innerHTML; 100% driven by snap.derived.proof_registry.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmProofInspector', {
    adds: '+ Adds',
    subtracts: '− Subtracts',
    multiplies: '× Multiplies',
    total: '= Total',
    collapseAll: '▾ Collapse All',
    expandAll: '▸ Expand All',
    item: 'Item',
    calculation: 'Calculation',
    hideBreakdown: 'Hide breakdown',
    showBreakdownInline: 'Show breakdown inline',
    inspectLinkedCalculation: 'Inspect linked calculation proof',
    calculationProofSheet: 'Calculation proof sheet',
    formulaSummary: 'Formula Summary',
    howSCalculated: 'How It’s Calculated',
    linkedItemsReferences: 'Linked Items & References ({count})',
    underlyingComponents: 'Underlying Components ({count})',
    noSubComponents: 'No sub-components logged for this item.',
    showAllItems: 'Show all {count} items in Side Drawer ⇔',
    source: 'Source: {source}',
    canonicalMissionLedger: 'Canonical Mission Ledger',
    asOf: 'As of: {date}',
    makePrimaryProof: 'Make Primary Proof →',
    back: '← Back',
    previousProof: 'Previous proof',
    proof: 'Proof',
    side: '⇔ Side',
    dockResizableSide: 'Dock to resizable side panel',
    full: '⤢ Full',
    expandFullView: 'Expand to full-view proof tree',
    close: 'Close',
    dragResizeDouble: 'Drag to resize · Double-click to reset width',
    peek: '↙ Peek',
    returnAnchoredQuick: 'Return to anchored quick peek',
    fullCalculationView: '∑ Full Calculation View',
    shrinkAnchoredQuick: 'Shrink to anchored quick peek',
    close2: '✕ Close',
    linkedInput: '↗ Linked Input · {name}',
    leafCalculation: 'Leaf Calculation',
    noDeeperLinked: 'No deeper linked sub-proofs. All underlying figures and sources are shown on the left.',
    inspectCalculationProof: 'Inspect calculation proof (∑)',
  });
  const { dataName } = window.__TK_WORDS__.names;
  /** The lines that the server made. The others have the name that the user gave to an asset or a cost. */
  const MADE_HERE = ['gross', 'debt', 'net', 'open', 'floor', 'crunch'];
  const rowName = (row) => (MADE_HERE.includes(row.id) ? dataName(row.label) : row.label);

  const proofState = {
    stack: [], // array of proof IDs (breadcrumbs)
    mode: 'peek', // 'peek' | 'drawer' | 'full'
    drawerWidth: 520,
    anchorRect: null,
    fullChildId: null,
    expandedGroups: {}, // rKey -> boolean
    registry: {},
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function setRegistry(reg) {
    proofState.registry = reg && typeof reg === 'object' ? reg : {};
  }

  function closeAll() {
    proofState.stack = [];
    proofState.fullChildId = null;
    removeOverlays();
  }

  function removeOverlays() {
    for (const id of ['proofPeekCard', 'proofDrawerShell', 'proofFullDialog']) {
      const n = document.getElementById(id);
      if (n) {
        if (n.tagName === 'DIALOG' && n.open) n.close();
        n.remove();
      }
    }
  }

  function firstDrillableChildId(pr) {
    const reg = proofState.registry;
    for (const r of pr.rows || []) {
      if (r && r.proof_id && reg[r.proof_id] && r.proof_id !== pr.id) return r.proof_id;
      for (const ch of (r && r.children) || []) {
        if (ch && ch.proof_id && reg[ch.proof_id] && ch.proof_id !== pr.id) return ch.proof_id;
      }
    }
    for (const c of pr.components || []) {
      if (c && c.proof_id && reg[c.proof_id] && c.proof_id !== pr.id) return c.proof_id;
    }
    return null;
  }

  function openProof(proofId, anchorEl) {
    if (!proofId || !proofState.registry[proofId]) return;
    if (anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
      proofState.anchorRect = anchorEl.getBoundingClientRect();
    }
    if (proofState.stack[proofState.stack.length - 1] !== proofId) {
      proofState.stack.push(proofId);
    }
    proofState.fullChildId = null;
    renderOverlay();
  }

  function buildProofBody(pr, opts = {}) {
    const reg = proofState.registry;
    const rows = Array.isArray(pr.rows) ? pr.rows : [];
    const comps = Array.isArray(pr.components) ? pr.components : [];
    const isCompact = Boolean(opts.compact);
    const inFullPrimary = Boolean(opts.inFullPrimary);
    const selectedChildId = opts.selectedChildId || '';
    const prefix = `${pr.id || 'p'}:${opts.paneKey || 'main'}`;

    const frag = document.createDocumentFragment();

    // Title & Headline
    const top = mk('div');
    top.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
    const h3 = mk('h3', '', dataName(pr.title) || pr.id || '');
    h3.style.margin = '0';
    const hl = mk('div', 'mm-kpi-val', pr.headline || '');
    hl.style.cssText = `font-size:${isCompact ? '19px' : '22px'};color:var(--mm-brand);overflow-wrap:anywhere;`;
    top.append(h3, hl);
    frag.appendChild(top);

    // Calculation Sheet
    const getRowChildren = (row, depth, seenIds) => {
      if (depth >= 6) return [];
      if (Array.isArray(row.children) && row.children.length) return row.children;
      const pid = row.proof_id;
      if (pid && reg[pid] && !seenIds.has(pid) && Array.isArray(reg[pid].rows) && reg[pid].rows.length) {
        return reg[pid].rows;
      }
      return [];
    };

    const expandableKeys = [];
    const collectExpandable = (list, depth, seenIds) => {
      list.forEach((row, idx) => {
        const rKey = `${prefix}:${row.id || idx}:d${depth}`;
        const kids = getRowChildren(row, depth, seenIds);
        if (kids.length) {
          expandableKeys.push(rKey);
          const nextSeen = new Set(seenIds);
          if (row.proof_id) nextSeen.add(row.proof_id);
          collectExpandable(kids, depth + 1, nextSeen);
        }
      });
    };
    collectExpandable(rows, 0, new Set([pr.id]));

    const isRowOpen = (rKey, row) => {
      if (Object.prototype.hasOwnProperty.call(proofState.expandedGroups, rKey)) {
        return Boolean(proofState.expandedGroups[rKey]);
      }
      return Boolean(row.default_open);
    };
    const allExpanded = expandableKeys.length > 0 && expandableKeys.every((k) => Boolean(proofState.expandedGroups[k]));

    if (rows.length) {
      const sw = mk('div', 'proof-sheet-wrap');
      const bar = mk('div', 'proof-sheet-bar');
      const leg = mk('div', 'proof-legend');
      leg.append(
        mk('span', 'lg-pos', say('adds')),
        mk('span', 'lg-neg', say('subtracts')),
        mk('span', 'lg-mul', say('multiplies')),
        mk('span', 'lg-tot', say('total')),
      );
      bar.appendChild(leg);
      if (expandableKeys.length) {
        const expAll = mk('button', 'proof-mode-btn', allExpanded ? say('collapseAll') : say('expandAll'));
        expAll.type = 'button';
        expAll.onclick = () => {
          const nextVal = !allExpanded;
          for (const k of expandableKeys) proofState.expandedGroups[k] = nextVal;
          renderOverlay();
        };
        bar.appendChild(expAll);
      }
      sw.appendChild(bar);

      const tbl = mk('table', 'proof-sheet');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      hr.appendChild(mk('th', '', say('item')));
      hr.appendChild(mk('th', 'col-calc', say('calculation')));
      thead.appendChild(hr);
      tbl.appendChild(thead);

      const tbody = document.createElement('tbody');
      const appendRows = (list, depth, seenIds) => {
        list.forEach((row, idx) => {
          const rKey = `${prefix}:${row.id || idx}:d${depth}`;
          const kids = getRowChildren(row, depth, seenIds);
          const hasKids = kids.length > 0;
          const open = hasKids && isRowOpen(rKey, row);
          const sign = String(row.sign || 'note');
          const tr = document.createElement('tr');
          const cls = [
            depth > 0 ? 'is-child' : '',
            sign === 'base' ? 'is-base' : '',
            sign === 'subtotal' ? 'is-subtotal' : '',
            sign === 'total' ? 'is-total' : '',
          ]
            .filter(Boolean)
            .join(' ');
          if (cls) tr.className = cls;
          tr.style.setProperty('--indent-lvl', String(depth));

          const td0 = document.createElement('td');
          const cell = mk('div', 'proof-item-cell');
          if (hasKids) {
            const eb = mk('button', 'proof-expand-btn', open ? '▾' : '▸');
            eb.type = 'button';
            eb.title = open ? say('hideBreakdown') : say('showBreakdownInline');
            eb.onclick = (e) => {
              e.stopPropagation();
              proofState.expandedGroups[rKey] = !open;
              renderOverlay();
            };
            cell.appendChild(eb);
          }
          const txt = mk('div');
          txt.style.cssText = 'min-width:0;flex:1;display:flex;flex-direction:column;gap:2px;';
          const nm = mk('div');
          nm.appendChild(document.createTextNode(row.item || rowName(row) || ''));
          const canDrill = Boolean(row.proof_id && reg[row.proof_id] && row.proof_id !== pr.id);
          if (canDrill) {
            const dc = mk('button', 'proof-drill-chip', '∑ ↗');
            dc.type = 'button';
            dc.title = say('inspectLinkedCalculation');
            dc.onclick = (e) => {
              e.stopPropagation();
              if (inFullPrimary) {
                proofState.fullChildId = row.proof_id;
                renderOverlay();
              } else {
                openProof(row.proof_id);
              }
            };
            nm.appendChild(dc);
          }
          txt.appendChild(nm);
          if (row.sign_reason) {
            const why = mk('div', 'mm-sub', row.sign_reason);
            why.style.fontSize = '10.5px';
            txt.appendChild(why);
          }
          cell.appendChild(txt);
          td0.appendChild(cell);

          const td1 = document.createElement('td');
          const cl = mk('div', 'proof-calc-line');
          if (row.op_label) cl.appendChild(mk('span', `proof-op-pill sign-${sign}`, row.op_label));
          cl.appendChild(mk('span', `proof-amt sign-${sign}`, row.amount || dataName(row.value) || ''));
          td1.appendChild(cl);
          tr.append(td0, td1);
          tbody.appendChild(tr);

          if (open) {
            const nextSeen = new Set(seenIds);
            if (row.proof_id) nextSeen.add(row.proof_id);
            appendRows(kids, depth + 1, nextSeen);
          }
        });
      };
      appendRows(rows, 0, new Set([pr.id]));
      tbl.appendChild(tbody);
      const tScroll = mk('div', 'mm-table-scroll');
      tScroll.tabIndex = 0;
      tScroll.setAttribute('role', 'region');
      tScroll.setAttribute('aria-label', say('calculationProofSheet'));
      tScroll.appendChild(tbl);
      sw.appendChild(tScroll);
      frag.appendChild(sw);
    }

    // Formula
    if (pr.formula) {
      const fw = mk('div');
      fw.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
      fw.appendChild(mk('div', 'mm-micro', rows.length ? say('formulaSummary') : say('howSCalculated')));
      fw.appendChild(mk('div', 'proof-formula', pr.formula));
      frag.appendChild(fw);
    }

    // Underlying Components
    const cw = mk('div');
    cw.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
    const ch = mk('div', 'mm-section-head');
    ch.style.marginBottom = '0';
    ch.appendChild(
      mk('strong', '', say(rows.length ? 'linkedItemsReferences' : 'underlyingComponents', { count: comps.length })),
    );
    cw.appendChild(ch);

    const visibleComps = isCompact ? comps.slice(0, 6) : comps;
    if (visibleComps.length === 0) {
      cw.appendChild(mk('div', 'mm-sub', say('noSubComponents')));
    } else {
      for (const c of visibleComps) {
        const canDrill = Boolean(c.proof_id && reg[c.proof_id]);
        if (canDrill) {
          const b = mk('button', 'proof-row-btn is-drill' + (selectedChildId === c.proof_id ? ' is-selected' : ''));
          b.type = 'button';
          b.appendChild(mk('span', '', c.label || ''));
          const val = mk('span', 'mm-mono', `${c.value || ''} ↗`);
          val.style.cssText = 'font-weight:700;color:var(--mm-brand);';
          b.appendChild(val);
          b.onclick = () => {
            if (inFullPrimary) {
              proofState.fullChildId = c.proof_id;
              renderOverlay();
            } else {
              openProof(c.proof_id);
            }
          };
          cw.appendChild(b);
        } else {
          const d = mk('div', 'proof-row-btn');
          d.appendChild(mk('span', '', c.label || ''));
          d.appendChild(mk('span', 'mm-mono', c.value || ''));
          cw.appendChild(d);
        }
      }
    }
    if (isCompact && comps.length > 6) {
      const more = mk('button', 'mm-icon-btn', say('showAllItems', { count: comps.length }));
      more.type = 'button';
      more.onclick = () => {
        proofState.mode = 'drawer';
        renderOverlay();
      };
      cw.appendChild(more);
    }
    frag.appendChild(cw);

    // Provenance Footer
    const meta = mk('div', 'mm-well');
    meta.style.cssText = 'cursor:default;display:flex;flex-direction:column;gap:4px;margin-top:auto;';
    meta.appendChild(mk('div', 'mm-sub', say('source', { source: pr.source || say('canonicalMissionLedger') })));
    if (pr.as_of) meta.appendChild(mk('div', 'mm-sub mm-mono', say('asOf', { date: pr.as_of })));
    if (opts.promoteBtnId) {
      const pb = mk('button', 'mm-icon-btn active', say('makePrimaryProof'));
      pb.type = 'button';
      pb.style.alignSelf = 'flex-start';
      pb.onclick = () => openProof(opts.promoteBtnId);
      meta.appendChild(pb);
    }
    frag.appendChild(meta);
    return frag;
  }

  function renderOverlay() {
    removeOverlays();
    if (!proofState.stack.length) return;
    const pid = proofState.stack[proofState.stack.length - 1];
    const pr = proofState.registry[pid];
    if (!pr) return;

    const mkModeBtn = (label, title, fn) => {
      const b = mk('button', 'proof-mode-btn', label);
      b.type = 'button';
      b.title = title;
      b.onclick = fn;
      return b;
    };

    if (proofState.mode === 'peek') {
      const aside = mk('aside', 'proof-peek');
      aside.id = 'proofPeekCard';
      const hdr = mk('div', 'mm-section-head');
      hdr.style.marginBottom = '0';
      const left = mk('div', 'mm-icon-group');
      if (proofState.stack.length > 1) {
        left.appendChild(
          mkModeBtn(say('back'), say('previousProof'), () => {
            proofState.stack.pop();
            renderOverlay();
          }),
        );
      }
      left.appendChild(mk('span', 'mm-badge brand mm-mono', `∑ ${pr.code || pr.kind || say('proof')}`));
      const right = mk('div', 'proof-mode-bar');
      right.append(
        mkModeBtn(say('side'), say('dockResizableSide'), () => {
          proofState.mode = 'drawer';
          renderOverlay();
        }),
        mkModeBtn(say('full'), say('expandFullView'), () => {
          proofState.mode = 'full';
          renderOverlay();
        }),
        mkModeBtn('✕', say('close'), closeAll),
      );
      hdr.append(left, right);
      aside.appendChild(hdr);
      aside.appendChild(buildProofBody(pr, { compact: true }));
      document.body.appendChild(aside);

      // Viewport-clamped placement
      const vpW = window.innerWidth || 1200;
      const vpH = window.innerHeight || 800;
      const ar = proofState.anchorRect;
      const prRect = aside.getBoundingClientRect();
      let leftPx = Math.max(12, Math.round((vpW - prRect.width) / 2));
      let topPx = Math.max(12, Math.round((vpH - prRect.height) / 3));
      if (ar) {
        leftPx = Math.min(vpW - prRect.width - 12, Math.max(12, ar.left));
        topPx = ar.bottom + 8 + prRect.height <= vpH - 12 ? ar.bottom + 8 : Math.max(12, ar.top - prRect.height - 8);
      }
      aside.style.left = `${Math.round(leftPx)}px`;
      aside.style.top = `${Math.round(topPx)}px`;
      return;
    }

    if (proofState.mode === 'drawer') {
      const shell = mk('aside', 'proof-drawer-shell');
      shell.id = 'proofDrawerShell';
      shell.style.setProperty('--proof-drawer-w', `${Math.max(360, Math.min(960, proofState.drawerWidth))}px`);

      // Drag-to-resize handle
      const handle = mk('div', 'proof-resize-handle');
      handle.title = say('dragResizeDouble');
      handle.ondblclick = () => {
        proofState.drawerWidth = 520;
        shell.style.setProperty('--proof-drawer-w', '520px');
      };
      handle.onpointerdown = (ev) => {
        ev.preventDefault();
        shell.classList.add('is-resizing');
        const startX = ev.clientX;
        // It stands at the end of the page, which is on the left where reading starts from the right.
        const way = document.documentElement?.dir === 'rtl' ? -1 : 1;
        const startW = shell.getBoundingClientRect().width;
        const onMove = (m) => {
          const nw = Math.max(360, Math.min(960, Math.round(startW + (startX - m.clientX) * way)));
          proofState.drawerWidth = nw;
          shell.style.setProperty('--proof-drawer-w', `${nw}px`);
        };
        const onUp = () => {
          shell.classList.remove('is-resizing');
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      };

      const sc = mk('div', 'proof-drawer-scroll');
      const hdr = mk('div', 'mm-section-head proof-sticky-hdr');
      hdr.style.marginBottom = '0';
      const left = mk('div', 'mm-icon-group');
      if (proofState.stack.length > 1) {
        left.appendChild(
          mkModeBtn(say('back'), say('previousProof'), () => {
            proofState.stack.pop();
            renderOverlay();
          }),
        );
      }
      left.appendChild(mk('span', 'mm-badge brand mm-mono', `∑ ${pr.code || pr.kind || say('proof')}`));
      const right = mk('div', 'proof-mode-bar');
      right.append(
        mkModeBtn(say('peek'), say('returnAnchoredQuick'), () => {
          proofState.mode = 'peek';
          renderOverlay();
        }),
        mkModeBtn(say('full'), say('expandFullView'), () => {
          proofState.mode = 'full';
          renderOverlay();
        }),
        mkModeBtn('✕', say('close'), closeAll),
      );
      hdr.append(left, right);
      sc.appendChild(hdr);
      sc.appendChild(buildProofBody(pr, { compact: false }));
      shell.append(handle, sc);
      document.body.appendChild(shell);
      return;
    }

    // mode === 'full': Native <dialog> 2-pane Proof Tree
    const dlg = document.createElement('dialog');
    dlg.id = 'proofFullDialog';
    dlg.className = 'proof-full-dialog';
    dlg.addEventListener('cancel', () => closeAll());

    const hdr = mk('div', 'proof-full-hdr');
    const left = mk('div', 'mm-icon-group');
    left.appendChild(mk('span', 'mm-badge brand mm-mono', say('fullCalculationView')));
    const crumbs = mk('div', 'proof-crumbs');
    proofState.stack.forEach((id, idx) => {
      if (idx > 0) crumbs.appendChild(mk('span', 'mm-sub', '›'));
      const item = proofState.registry[id];
      const cb = mk('button', 'proof-crumb-btn', (item && (item.code || dataName(item.title))) || id);
      cb.type = 'button';
      if (idx === proofState.stack.length - 1) cb.style.borderColor = 'var(--mm-brand)';
      cb.onclick = () => {
        proofState.stack = proofState.stack.slice(0, idx + 1);
        proofState.fullChildId = null;
        renderOverlay();
      };
      crumbs.appendChild(cb);
    });
    left.appendChild(crumbs);

    const right = mk('div', 'proof-mode-bar');
    right.append(
      mkModeBtn(say('peek'), say('shrinkAnchoredQuick'), () => {
        proofState.mode = 'peek';
        renderOverlay();
      }),
      mkModeBtn(say('side'), say('dockResizableSide'), () => {
        proofState.mode = 'drawer';
        renderOverlay();
      }),
      mkModeBtn(say('close2'), say('close'), closeAll),
    );
    hdr.append(left, right);
    dlg.appendChild(hdr);

    const childId =
      proofState.fullChildId && proofState.registry[proofState.fullChildId]
        ? proofState.fullChildId
        : firstDrillableChildId(pr);
    const childPr = childId ? proofState.registry[childId] : null;

    const grid = mk('div', 'proof-full-grid');
    const pLeft = mk('div', 'proof-full-pane');
    pLeft.appendChild(
      buildProofBody(pr, { compact: false, inFullPrimary: true, selectedChildId: childId || '', paneKey: 'full-left' }),
    );
    const pRight = mk('div', 'proof-full-pane');
    if (childPr) {
      pRight.appendChild(
        mk(
          'span',
          'mm-badge brand mm-mono',
          say('linkedInput', { name: childPr.code || childPr.kind || say('proof') }),
        ),
      );
      pRight.appendChild(buildProofBody(childPr, { compact: false, promoteBtnId: childPr.id, paneKey: 'full-right' }));
    } else {
      const leaf = mk('div', 'mm-well');
      leaf.style.cursor = 'default';
      leaf.appendChild(mk('strong', '', say('leafCalculation')));
      leaf.appendChild(mk('div', 'mm-sub', say('noDeeperLinked')));
      pRight.appendChild(leaf);
    }
    grid.append(pLeft, pRight);
    dlg.appendChild(grid);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  function createProofTrigger(proofId, labelText) {
    if (!proofId || !proofState.registry[proofId]) {
      return mk('span', '', labelText);
    }
    const btn = mk('button', 'proof-num-btn');
    btn.type = 'button';
    btn.title = say('inspectCalculationProof');
    btn.appendChild(mk('span', '', labelText));
    btn.appendChild(mk('span', 'mm-calc-trigger', '∑'));
    btn.onclick = (e) => {
      e.stopPropagation();
      openProof(proofId, btn);
    };
    return btn;
  }

  window.__TK_PROOF__ = {
    setRegistry,
    openProof,
    closeAll,
    createProofTrigger,
  };
})();
