// Unified Stage 2–4 workspace + cross-screen Ink Review host controller for ThoughtKnot.
// Wires bundled Stage 2–4 UI into the MCP App & /app shell over the Tier 2-only thoughtknot_core_request tool. Zero
// innerHTML; graceful boardels fallback when SQLite3MC Core returns 503/unavailable.
(function () {
  const say = window.__TK_WORDS__.wordsFor('drawOver', {
    count: { one: '{count} saved ink note', other: '{count} saved ink notes' },
    drawing: 'Drawing Ink Review — Esc to finish',
    hide: '👁 Hide Ink',
    show: '👁 Show Ink',
    quick: 'Quick Ideate',
    close: 'Close all notes',
    saved: 'Your drawing is saved.',
    noPrivate: 'Private Tier 1 Core API is forbidden inside MCP ThoughtKnot.',
    failed: 'Core request failed.',
    notSaved: 'Ink save failed: {reason}',
  });

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const refusal = (message, status, code) => Object.assign(new Error(message), { status, code });
  const why = (sc) => sc?.error && (window.__TK_WHY__?.(sc, sc.status) ?? sc.error);
  function createMcpCoreApi(callTool) {
    return async function mcpCoreApi(url, { method = 'GET', body } = {}) {
      const raw = String(url || '');
      if (raw.startsWith('/api/core/private') || raw.includes('/private/')) {
        throw refusal(say('noPrivate'), 403, 'forbidden');
      }
      const corePath = raw.replace(/^\/api\/core\/research/, '') || '/';
      const res = await callTool('thoughtknot_core_request', {
        method,
        path: corePath.startsWith('/') ? corePath : '/' + corePath,
        ...(body !== undefined ? { body } : {}),
      });
      const sc = res?.structuredContent;
      if (!sc || sc.ok === false) {
        throw refusal(why(sc) || say('failed'), sc?.status || 500, sc?.code || 'error');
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
      const round = { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
      const look = { d, fill: 'none', stroke: color, 'stroke-width': '2.5', ...round };
      for (const [name, value] of Object.entries(look)) p.setAttribute(name, value);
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
    getFrom = null,
    menuFor = null,
    keeping = null,
    els,
  }) {
    const coreApi = createMcpCoreApi(callTool);
    let subMode = 'stage2';
    let stage2Ws = null;
    let inkActive = false;
    let inkVisible = true;
    let activeStroke = null;
    let inkLens = null;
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
        els.globalInkStatus.textContent = say(inkActive ? 'drawing' : 'count', { count });
      }
      if (els.btnGlobalInkVis) els.btnGlobalInkVis.textContent = say(inkVisible ? 'hide' : 'show');
      if (els.globalInkOverlay) {
        els.globalInkOverlay.hidden = onStage2 || (!inkActive && (!inkVisible || count === 0));
        els.globalInkOverlay.classList.toggle('drawing', inkActive && !onStage2);
        els.globalInkOverlay.setAttribute('aria-hidden', inkActive ? 'false' : 'true');
      }
    };

    const readAgain = async () => {
      const res = await callTool('thoughtknot_app_snapshot', {});
      if (res?.structuredContent) onSnapshot?.(res.structuredContent);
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
          // One sign and one store of typing for the whole page.
          saving: keeping?.saving,
          kept: keeping?.kept,
          // The bridge above acts as an assistant. On the user's own local page, their jobs go in by its own door.
          userApi: () => (typeof window.__tkHostApi === 'function' ? window.__tkHostApi : null),
          checkUrl: (id) => {
            const address = getAppAddress?.();
            return address ? `${address}/app?note=${encodeURIComponent(id)}` : '';
          },
          // The rest of the app keeps its own copies, and would save an older one over a new check.
          onChecked: readAgain,
          onClose: () => closeNotesOverlay(),
          // Strategy has a screen of its own here, so only what the user chose opens instead.
          startsWith: () => 'chosen',
          onNewNote,
          onToggleDetails: (open) => {
            if (els.stage2Side) els.stage2Side.hidden = !open;
          },
          menu: () => [
            ...(menuFor?.(stage2Ws?.getActiveContainerId(), stage2Ws?.getNodes?.()) ?? []),
            { label: say('quick'), wide: true, run: () => setSubMode('quick') },
            { label: say('close'), run: () => closeNotesOverlay() },
          ],
        },
      });
      return stage2Ws;
    };

    /** Shows the notes or the quick canvas. Returns whether it is the notes. */
    const showSubMode = (next) => {
      subMode = next === 'quick' ? 'quick' : 'stage2';
      if (els.btnCanvasStage2) els.btnCanvasStage2.classList.toggle('active', subMode === 'stage2');
      if (els.btnCanvasQuick) els.btnCanvasQuick.classList.toggle('active', subMode === 'quick');
      if (els.canvasModeBar) els.canvasModeBar.hidden = false;
      const useStage2 = subMode === 'stage2';
      if (els.stage2Wrap) els.stage2Wrap.hidden = !useStage2;
      if (els.canvasToolbar) els.canvasToolbar.hidden = useStage2;
      if (els.stage) els.stage.hidden = useStage2;
      return useStage2;
    };

    /** Another screen comes: what was being drawn on this one is saved, and the pen is put away. */
    const stopInk = () => {
      endStroke();
      if (inkActive) toggleGlobalInk(false);
      stage2Ws?.stopDrawing?.();
    };

    const setSubMode = (next) => {
      if (next !== subMode) stopInk();
      if (showSubMode(next)) {
        void ensureStage2()?.load();
      } else if (typeof window.__TK_RENDER_QUICK_CANVAS__ === 'function') {
        window.__TK_RENDER_QUICK_CANVAS__();
      }
      syncOverlay();
    };

    const activateCanvas = () => setSubMode(subMode);
    /** Lays the notes over the screen, which is at the same place afterwards. */
    const showOverlay = () => {
      if (!els.notesOverlayDialog) return;
      if (typeof window !== 'undefined') savedScrollPos = { x: window.scrollX || 0, y: window.scrollY || 0 };
      if (!els.notesOverlayDialog.open) els.notesOverlayDialog.showModal?.();
    };

    /** `isBack` is for notes that only stepped aside. Otherwise there is no screen to go back to. */
    const openNotesOverlay = ({ isBack = false } = {}) => {
      if (!isBack) stage2Ws?.forgetWay?.();
      stopInk();
      activateCanvas();
      showOverlay();
      syncOverlay();
    };

    const openContainer = (containerId, at = null) => {
      stopInk();
      // A note that is opened from another screen goes back to it.
      const title = isOverlayOpen() ? null : getFrom?.();
      const from = title ? { title, run: () => closeNotesOverlay() } : null;
      showSubMode('stage2');
      showOverlay();
      void ensureStage2()?.focusContainer(containerId, at, from);
      syncOverlay();
    };

    const closeNotesOverlay = () => {
      if (!isOverlayOpen()) return;
      stopInk();
      els.notesOverlayDialog.close('close');
    };

    const hideCanvasChrome = () => {
      if (els.canvasModeBar) els.canvasModeBar.hidden = true;
      if (els.stage2Wrap) els.stage2Wrap.hidden = true;
    };

    const toggleGlobalInk = (force) => {
      inkActive = typeof force === 'boolean' ? force : !inkActive;
      inkLens = getLens ? getLens() : lastLens;
      syncInkButton();
      if (isOverlayOpen() && subMode === 'stage2') ensureStage2()?.toggleInkDrawMode?.(inkActive);
      syncOverlay();
      return inkActive;
    };

    const saveScreenInk = async (pts, lens) => {
      const payload = buildScreenInkPayload(pts, lens);
      // The workspace saves as the user where it can, and says which device drew it, so that it can be undone here.
      const save = ensureStage2()?.api || coreApi;
      try {
        await save('/api/core/research/ink/annotate', { method: 'POST', body: payload });
        setStatus(say('saved'));
        if (isOverlayOpen() && subMode === 'stage2' && stage2Ws) await stage2Ws.load();
        return;
      } catch (err) {
        if (err?.status !== 503 && err?.code !== 'unavailable')
          return void setStatus(say('notSaved', { reason: err?.message || err }));
      }
      // Graceful fallback when SQLite3MC Core key is not configured: save to Tier 2 boardels.
      const id = 'ink-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
      const res = await callTool('thoughtknot_app_save', {
        collection: 'boardels',
        record: { id, topic: getTopic ? getTopic() : 'workspace-main', kind: 'ink', target_screen: lens, pts, rev: 1 },
      });
      if (onSnapshot && res?.structuredContent) onSnapshot(res.structuredContent);
      setStatus(say('saved'));
    };

    function endStroke() {
      const pts = activeStroke;
      activeStroke = null;
      // It is on the screen where the pen was taken up, which can be another one by now.
      if (pts?.length >= 2) void saveScreenInk(pts, inkLens ?? lastLens);
      return Boolean(pts);
    }

    if (els.btnCloseStage2Side) els.btnCloseStage2Side.onclick = () => stage2Ws?.setDetails(false);
    if (els.btnCanvasStage2) els.btnCanvasStage2.onclick = () => setSubMode('stage2');
    if (els.btnCanvasQuick) els.btnCanvasQuick.onclick = () => setSubMode('quick');
    if (els.btnGlobalInk) els.btnGlobalInk.onclick = () => toggleGlobalInk();
    if (els.btnGlobalInkDone) els.btnGlobalInkDone.onclick = () => toggleGlobalInk(false);
    if (els.btnGlobalInkVis)
      els.btnGlobalInkVis.onclick = () => {
        inkVisible = !inkVisible;
        syncOverlay();
      };

    if (els.globalInkOverlay) {
      const toOverlayPoint = (ev) => {
        const r = els.globalInkOverlay.getBoundingClientRect();
        const { clientWidth: cw = 0, clientHeight: ch = 0 } = els.globalInkOverlay;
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
      els.globalInkOverlay.addEventListener('pointerup', () => endStroke() && syncOverlay());
      els.globalInkOverlay.addEventListener('pointercancel', () => {
        activeStroke = null;
        syncOverlay();
      });
    }

    if (els.notesOverlayDialog) {
      // Escape closes it without the button. While it is still in sight, a line can be saved.
      els.notesOverlayDialog.addEventListener('cancel', (ev) => ev.defaultPrevented || stopInk());
      els.notesOverlayDialog.addEventListener('close', () => {
        els.notesOverlayDialog.returnValue = '';
        stopInk();
        if (savedScrollPos && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          window.scrollTo(savedScrollPos.x, savedScrollPos.y);
          savedScrollPos = null;
        }
        syncOverlay();
        // Whichever way the notes were left, the screen under them shows what was changed.
        if (stage2Ws) void readAgain().catch(() => {});
      });
    }

    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && inkActive) toggleGlobalInk(false);
      });
    }

    // Ensure status label container exists for accessibility.
    if (els.globalInkBar && !els.globalInkStatus) {
      els.globalInkStatus = Object.assign(doc.createElement('span'), { className: 'mm-sub' });
      els.globalInkBar.prepend(els.globalInkStatus);
    }

    syncInkButton();
    return {
      activateCanvas,
      openNotesOverlay,
      openContainer,
      closeNotesOverlay,
      readAgain,
      isOverlayOpen,
      hideCanvasChrome,
      setSubMode,
      getSubMode: () => subMode,
      getNotes: () => stage2Ws,
      loadNotes: () => ensureStage2()?.load(),
      getCachedNodes: () => stage2Ws?.getNodes?.() ?? [],
      getCachedPlacements: () => stage2Ws?.getPlacements?.() ?? [],
      toggleGlobalInk,
      syncGlobalInkForLens: (lens, boardels) => {
        if (inkActive && lens !== inkLens) stopInk();
        lastLens = lens;
        if (Array.isArray(boardels)) latestBoardels = boardels;
        syncOverlay();
      },
      reloadIfActive: () => {
        if (isOverlayOpen() && subMode === 'stage2' && stage2Ws) void stage2Ws.load();
      },
      coreApi: (at, opts) => (ensureStage2()?.api || coreApi)(`/api/core/research${at}`, opts),
    };
  }

  window.__TK_MCP_STAGE2_HOST__ = { createMcpCoreApi, createUnifiedStage2Host, renderGlobalInkStrokes };
})();
