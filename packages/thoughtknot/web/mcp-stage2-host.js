// Unified Stage 2–4 workspace + cross-screen Ink Review host controller for ThoughtKnot.
// Wires bundled Stage 2–4 UI into the MCP App & /app shell over the Tier 2-only thoughtknot_core_request tool.
// Zero innerHTML; graceful boardels fallback when SQLite3MC Core returns 503/unavailable.
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function mk(doc, tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function createMcpCoreApi(callTool) {
    return async function mcpCoreApi(url, { method = 'GET', body } = {}) {
      const raw = String(url || '');
      if (raw.startsWith('/api/core/private') || raw.includes('/private/')) {
        const err = new Error('Private Tier 1 Core API is forbidden inside MCP ThoughtKnot.');
        err.status = 403;
        err.code = 'forbidden';
        throw err;
      }
      const corePath = raw.replace(/^\/api\/core\/research/, '') || '/';
      const res = await callTool('thoughtknot_core_request', {
        method,
        path: corePath.startsWith('/') ? corePath : '/' + corePath,
        ...(body !== undefined ? { body } : {}),
      });
      const sc = res?.structuredContent;
      if (!sc || sc.ok === false) {
        const err = new Error(sc?.error || 'Core request failed.');
        err.status = sc?.status || 500;
        err.code = sc?.code || 'error';
        throw err;
      }
      return sc.data;
    };
  }

  function strokePointsToPath(pts) {
    if (!Array.isArray(pts) || pts.length < 2) return '';
    return pts.map(([x, y], i) => (i === 0 ? `M${x},${y}` : `L${x},${y}`)).join(' ');
  }

  function buildScreenInkPayload(pts, targetScreen) {
    return {
      target_id: `screen:${targetScreen}`,
      anchor_space: 'container',
      strokes: [{ path_json: pts, coord_unit: 'px', color: '#e11d48', width: 2.5 }],
    };
  }

  function renderGlobalInkStrokes({ doc, svgEl, lens, boardels = [], activePts = null, visible = true }) {
    if (!svgEl) return 0;
    svgEl.textContent = '';
    const matching = (Array.isArray(boardels) ? boardels : []).filter(
      (b) => b && b.kind === 'ink' && b.target_screen === lens && Array.isArray(b.pts) && b.pts.length >= 2,
    );
    if (!visible) return matching.length;
    const appendPath = (pts, color, dash) => {
      const d = strokePointsToPath(pts);
      if (!d) return;
      const p = doc.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', color);
      p.setAttribute('stroke-width', '2.5');
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      if (dash) p.setAttribute('stroke-dasharray', dash);
      svgEl.appendChild(p);
    };
    for (const b of matching) appendPath(b.pts, '#e11d48', '');
    if (Array.isArray(activePts) && activePts.length >= 2) appendPath(activePts, '#2563eb', '4 3');
    return matching.length;
  }

  function createUnifiedStage2Host({
    doc = globalThis.document,
    callTool,
    getLens,
    getTopic,
    getScope,
    onScopeChange = null,
    getAppAddress = null,
    onSnapshot,
    setStatus,
    onNewNote = null,
    els,
  }) {
    const coreApi = createMcpCoreApi(callTool);
    let subMode = 'stage2';
    let stage2Ws = null;
    let inkActive = false;
    let inkVisible = true;
    let activeStroke = null;
    let latestBoardels = [];
    let lastLens = getLens ? getLens() : 'dashboard';
    let savedScrollPos = null;

    const isOverlayOpen = () => Boolean(els.notesOverlayDialog && els.notesOverlayDialog.open);

    const syncInkButton = () => {
      if (!els.btnGlobalInk) return;
      els.btnGlobalInk.classList.toggle('active', inkActive);
      els.btnGlobalInk.setAttribute('aria-pressed', inkActive ? 'true' : 'false');
    };

    const syncOverlay = () => {
      const lens = getLens ? getLens() : lastLens;
      lastLens = lens;
      const onStage2 = isOverlayOpen() && subMode === 'stage2';
      const count = renderGlobalInkStrokes({
        doc,
        svgEl: els.globalInkOverlay,
        lens,
        boardels: latestBoardels,
        activePts: activeStroke,
        visible: inkVisible && !onStage2,
      });
      if (els.globalInkBar) els.globalInkBar.hidden = !inkActive && count === 0;
      if (els.globalInkStatus) {
        const modeTxt = inkActive
          ? 'Drawing Ink Review — Esc to finish'
          : `${count} saved ink note${count === 1 ? '' : 's'}`;
        els.globalInkStatus.textContent = modeTxt;
      }
      if (els.btnGlobalInkVis) els.btnGlobalInkVis.textContent = inkVisible ? '👁 Hide Ink' : '👁 Show Ink';
      if (els.globalInkOverlay) {
        els.globalInkOverlay.hidden = onStage2 || (!inkActive && (!inkVisible || count === 0));
        els.globalInkOverlay.classList.toggle('drawing', inkActive && !onStage2);
        els.globalInkOverlay.setAttribute('aria-hidden', inkActive ? 'false' : 'true');
      }
    };

    const ensureStage2 = () => {
      if (stage2Ws) return stage2Ws;
      const mod = window.__TK_STAGE2_WORKSPACE__;
      if (!mod || typeof mod.createStage2Workspace !== 'function' || !els.stage2Main) return null;
      stage2Ws = mod.createStage2Workspace({
        doc,
        hostEl: els.stage2Main,
        inspectorEl: els.stage2Inspector,
        getZone: () => 'research',
        getTopic: () => (getScope ? getScope() : getTopic ? getTopic() : ''),
        onAreaChange: onScopeChange,
        api: coreApi,
        setStatus,
        onBackToIdeate: () => setSubMode('quick'),
        host: {
          // The bridge above acts as an assistant. On the user's own local page, their jobs go in by its own door.
          userApi: () => (typeof window.__tkHostApi === 'function' ? window.__tkHostApi : null),
          checkUrl: (id) => {
            const address = getAppAddress?.();
            return address ? `${address}/app?note=${encodeURIComponent(id)}` : '';
          },
          // The rest of the app keeps its own copies, and would save an older one over a new check.
          onChecked: async () => {
            const res = await callTool('thoughtknot_app_snapshot', {});
            if (res?.structuredContent) onSnapshot?.(res.structuredContent);
          },
          onClose: () => closeNotesOverlay(),
          onNewNote,
          onToggleDetails: (open) => {
            if (els.stage2Side) els.stage2Side.hidden = !open;
          },
          menu: () => [
            { label: 'Quick Ideate', wide: true, run: () => setSubMode('quick') },
            { label: 'Close all notes', run: () => closeNotesOverlay() },
          ],
        },
      });
      return stage2Ws;
    };

    const setSubMode = (next) => {
      subMode = next === 'quick' ? 'quick' : 'stage2';
      if (els.btnCanvasStage2) els.btnCanvasStage2.classList.toggle('active', subMode === 'stage2');
      if (els.btnCanvasQuick) els.btnCanvasQuick.classList.toggle('active', subMode === 'quick');
      if (els.canvasModeBar) els.canvasModeBar.hidden = false;
      const useStage2 = subMode === 'stage2';
      if (els.stage2Wrap) els.stage2Wrap.hidden = !useStage2;
      if (els.canvasToolbar) els.canvasToolbar.hidden = useStage2;
      if (els.stage) els.stage.hidden = useStage2;
      if (useStage2) {
        const ws = ensureStage2();
        if (ws) void ws.load();
      } else if (typeof window.__TK_RENDER_QUICK_CANVAS__ === 'function') {
        window.__TK_RENDER_QUICK_CANVAS__();
      }
      syncOverlay();
    };

    const activateCanvas = () => setSubMode(subMode);

    const openNotesOverlay = () => {
      if (!els.notesOverlayDialog) {
        activateCanvas();
        return;
      }
      if (typeof window !== 'undefined') {
        savedScrollPos = { x: window.scrollX || 0, y: window.scrollY || 0 };
      }
      activateCanvas();
      if (!els.notesOverlayDialog.open && typeof els.notesOverlayDialog.showModal === 'function') {
        els.notesOverlayDialog.showModal();
      }
      syncOverlay();
    };

    const openContainer = (containerId) => {
      subMode = 'stage2';
      if (els.btnCanvasStage2) els.btnCanvasStage2.classList.add('active');
      if (els.btnCanvasQuick) els.btnCanvasQuick.classList.remove('active');
      if (els.canvasModeBar) els.canvasModeBar.hidden = false;
      if (els.stage2Wrap) els.stage2Wrap.hidden = false;
      if (els.canvasToolbar) els.canvasToolbar.hidden = true;
      if (els.stage) els.stage.hidden = true;
      if (els.notesOverlayDialog) {
        if (typeof window !== 'undefined') savedScrollPos = { x: window.scrollX || 0, y: window.scrollY || 0 };
        if (!els.notesOverlayDialog.open && typeof els.notesOverlayDialog.showModal === 'function') {
          els.notesOverlayDialog.showModal();
        }
      }
      const ws = ensureStage2();
      if (ws && typeof ws.focusContainer === 'function') void ws.focusContainer(containerId);
      else if (ws) void ws.load();
      syncOverlay();
    };

    const closeNotesOverlay = () => {
      if (els.notesOverlayDialog && els.notesOverlayDialog.open) {
        els.notesOverlayDialog.close('close');
      }
    };

    const hideCanvasChrome = () => {
      if (els.canvasModeBar) els.canvasModeBar.hidden = true;
      if (els.stage2Wrap) els.stage2Wrap.hidden = true;
    };

    const toggleGlobalInk = (force) => {
      inkActive = typeof force === 'boolean' ? force : !inkActive;
      syncInkButton();
      if (isOverlayOpen() && subMode === 'stage2') {
        const ws = ensureStage2();
        if (ws && typeof ws.toggleInkDrawMode === 'function') ws.toggleInkDrawMode(inkActive);
      }
      syncOverlay();
      return inkActive;
    };

    const saveScreenInk = async (pts, lens) => {
      const inkMod = window.__TK_INK_ANYWHERE__;
      const payload = buildScreenInkPayload(pts, lens);
      // The workspace saves as the user where it can, and says which device drew it, so that it can be undone here.
      const save = ensureStage2()?.api || coreApi;
      try {
        if (inkMod && typeof inkMod.commitObjectInk === 'function') {
          await inkMod.commitObjectInk(save, '/api/core/research', payload);
        } else {
          await save('/api/core/research/ink/annotate', { method: 'POST', body: payload });
        }
        setStatus(`Saved object-attached Ink on ${lens}.`);
        if (isOverlayOpen() && subMode === 'stage2' && stage2Ws) await stage2Ws.load();
        return;
      } catch (err) {
        if (err?.status !== 503 && err?.code !== 'unavailable') {
          setStatus(`Ink save failed: ${err?.message || err}`);
          return;
        }
      }
      // Graceful fallback when SQLite3MC Core key is not configured: save to Tier 2 boardels.
      const id = 'ink-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
      const res = await callTool('thoughtknot_app_save', {
        collection: 'boardels',
        record: { id, topic: getTopic ? getTopic() : 'workspace-main', kind: 'ink', target_screen: lens, pts, rev: 1 },
      });
      if (onSnapshot && res?.structuredContent) onSnapshot(res.structuredContent);
      setStatus(`Saved Ink annotation on ${lens}.`);
    };

    if (els.btnCloseStage2Side) els.btnCloseStage2Side.onclick = () => stage2Ws?.setDetails(false);
    if (els.btnCanvasStage2) els.btnCanvasStage2.onclick = () => setSubMode('stage2');
    if (els.btnCanvasQuick) els.btnCanvasQuick.onclick = () => setSubMode('quick');
    if (els.btnGlobalInk) els.btnGlobalInk.onclick = () => toggleGlobalInk();
    if (els.btnGlobalInkDone) els.btnGlobalInkDone.onclick = () => toggleGlobalInk(false);
    if (els.btnGlobalInkVis) {
      els.btnGlobalInkVis.onclick = () => {
        inkVisible = !inkVisible;
        syncOverlay();
      };
    }

    if (els.globalInkOverlay) {
      const toOverlayPoint = (ev) => {
        const r = els.globalInkOverlay.getBoundingClientRect();
        const cw = Number(els.globalInkOverlay.clientWidth) || 0;
        const ch = Number(els.globalInkOverlay.clientHeight) || 0;
        const rawZoom = window.__TK_UI_PREFS__?.getPrefs?.().uiZoom || 1;
        const zoom = Number.isFinite(Number(rawZoom)) && Number(rawZoom) > 0 ? Number(rawZoom) : 1;
        const scaleX = r.width && cw ? cw / r.width : 1 / zoom;
        const scaleY = r.height && ch ? ch / r.height : 1 / zoom;
        return [Math.round((ev.clientX - r.left) * scaleX), Math.round((ev.clientY - r.top) * scaleY)];
      };
      els.globalInkOverlay.addEventListener('pointerdown', (ev) => {
        if (!inkActive) return;
        ev.preventDefault();
        ev.stopPropagation();
        activeStroke = [toOverlayPoint(ev)];
        if (els.globalInkOverlay.setPointerCapture) els.globalInkOverlay.setPointerCapture(ev.pointerId);
        syncOverlay();
      });
      els.globalInkOverlay.addEventListener('pointermove', (ev) => {
        if (!activeStroke) return;
        activeStroke.push(toOverlayPoint(ev));
        syncOverlay();
      });
      els.globalInkOverlay.addEventListener('pointerup', () => {
        if (!activeStroke) return;
        const pts = activeStroke;
        activeStroke = null;
        if (pts.length >= 2) void saveScreenInk(pts, getLens ? getLens() : lastLens);
        syncOverlay();
      });
      els.globalInkOverlay.addEventListener('pointercancel', () => {
        if (!activeStroke) return;
        activeStroke = null;
        syncOverlay();
      });
    }

    if (els.notesOverlayDialog) {
      els.notesOverlayDialog.addEventListener('close', () => {
        els.notesOverlayDialog.returnValue = '';
        if (savedScrollPos && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          window.scrollTo(savedScrollPos.x, savedScrollPos.y);
          savedScrollPos = null;
        }
        syncOverlay();
      });
    }

    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && inkActive) toggleGlobalInk(false);
        const typing = /INPUT|TEXTAREA|SELECT/.test(ev.target?.tagName || '') || ev.target?.isContentEditable;
        if (ev.key === '/' && !typing && isOverlayOpen() && subMode === 'stage2') {
          ev.preventDefault();
          stage2Ws?.openSlashPalette?.();
        }
      });
    }

    // Ensure status label container exists for accessibility.
    if (els.globalInkBar && !els.globalInkStatus) {
      els.globalInkStatus = mk(doc, 'span', 'mm-sub', '');
      els.globalInkBar.prepend(els.globalInkStatus);
    }

    syncInkButton();
    return {
      activateCanvas,
      openNotesOverlay,
      openContainer,
      closeNotesOverlay,
      isOverlayOpen,
      hideCanvasChrome,
      setSubMode,
      getSubMode: () => subMode,
      getCachedNodes: () => (stage2Ws && typeof stage2Ws.getNodes === 'function' ? stage2Ws.getNodes() : []),
      getCachedPlacements: () =>
        stage2Ws && typeof stage2Ws.getPlacements === 'function' ? stage2Ws.getPlacements() : [],
      toggleGlobalInk,
      syncGlobalInkForLens: (lens, boardels) => {
        lastLens = lens;
        if (Array.isArray(boardels)) latestBoardels = boardels;
        syncOverlay();
      },
      reloadIfActive: () => {
        if (isOverlayOpen() && subMode === 'stage2' && stage2Ws) void stage2Ws.load();
      },
      // As the user where it can, as saving a drawing does.
      coreApi: (at, opts) => (ensureStage2()?.api || coreApi)(`/api/core/research${at}`, opts),
    };
  }

  window.__TK_MCP_STAGE2_HOST__ = { createMcpCoreApi, createUnifiedStage2Host, renderGlobalInkStrokes };
})();
