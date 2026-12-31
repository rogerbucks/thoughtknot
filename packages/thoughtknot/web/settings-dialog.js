// Unified Tabbed, Searchable Settings Dialog for ThoughtKnot (/, /app, and Antigravity MCP App).
// Zero innerHTML, strict host-vs-MCP secret boundary, ARIA tablist navigation, live cross-tab search.
(function (root) {
  const PREFS_KEY = 'tk-studio:ui-prefs';

  const TABS = Object.freeze([
    { id: 'appearance', label: 'Appearance', icon: '🎨' },
    { id: 'language', label: 'Language & Region', icon: '🌐' },
    { id: 'general', label: 'General & Workspace', icon: '⚙️' },
    { id: 'vault', label: 'Vault, Backup & Sync', icon: '🗄️' },
    { id: 'connectors', label: 'Connectors & Endpoints', icon: '🔌' },
    { id: 'security', label: 'Security & Secrets', icon: '🔒' },
  ]);

  const DEFAULT_UI_PREFS = Object.freeze({
    themeMode: 'auto',
    lightTheme: 'blue-white',
    darkTheme: 'midnight-slate',
    lightFontSize: 13,
    darkFontSize: 13,
    lightFontWeight: 400,
    darkFontWeight: 400,
    lightHeadWeight: 700,
    darkHeadWeight: 700,
    lightSmallSize: 12,
    darkSmallSize: 12,
    lightSmallWeight: 600,
    darkSmallWeight: 600,
    uiZoom: 1,
  });

  // Not picked, so web/ui-access.js uses the base look.
  const BASE_LOOK = Object.freeze({ textSize: undefined, corners: undefined, letters: undefined, signs: undefined });

  const TYPO_PRESETS = Object.freeze({
    'crisp-day': { fontSize: 13, fontWeight: 400, headWeight: 700, smallSize: 12, smallWeight: 600 },
    'anti-glare': { fontSize: 13, fontWeight: 450, headWeight: 700, smallSize: 12, smallWeight: 600 },
    compact: { fontSize: 12, fontWeight: 400, headWeight: 700, smallSize: 11, smallWeight: 600 },
    'large-read': { fontSize: 15, fontWeight: 400, headWeight: 700, smallSize: 13, smallWeight: 600 },
  });

  const SECRET_META = Object.freeze([
    {
      key: 'fastmailToken',
      label: 'Fastmail Read-Only API Token',
      placeholder: 'Paste new Fastmail read-only token…',
      keywords: 'fastmail jmap email token api secret keychain sealed references',
    },
    {
      key: 'sqlcipherToken',
      label: 'SQLCipher Daemon Bearer Token',
      placeholder: 'Paste new SQLCipher token…',
      keywords: 'sqlcipher database daemon bearer token secret keychain sealed',
    },
    {
      key: 'omlxApiKey',
      label: 'oMLX Local API Key (optional)',
      placeholder: 'Paste local oMLX key if required…',
      keywords: 'omlx vision ocr ai local api key token secret keychain sealed',
    },
  ]);

  function mk(doc, tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function tokenizeQuery(query) {
    return String(query || '')
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  function matchesSearchQuery(entry, query) {
    const tokens = tokenizeQuery(query);
    if (tokens.length === 0) return true;
    const hay = [entry?.tabLabel, entry?.section, entry?.label, entry?.hint, entry?.keywords]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return tokens.every((t) => hay.includes(t));
  }

  function createFallbackUiPrefs() {
    const prefs = Object.assign({}, DEFAULT_UI_PREFS);
    const listeners = new Set();
    try {
      const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) || '{}');
      if (saved && typeof saved === 'object') Object.assign(prefs, saved);
    } catch (_) {}

    const keeper = window.__TK_ACCESS__?.keeper(prefs, () => applyPrefs());

    function activeSide() {
      if (prefs.themeMode === 'dark') return 'dark';
      if (prefs.themeMode === 'light') return 'light';
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }

    function applyPrefs() {
      const docEl = document.documentElement;
      docEl.setAttribute('data-light-theme', prefs.lightTheme);
      docEl.setAttribute('data-dark-theme', prefs.darkTheme);
      if (prefs.themeMode === 'auto') docEl.removeAttribute('data-theme');
      else docEl.setAttribute('data-theme', prefs.themeMode);

      const s = docEl.style;
      s.setProperty('--mm-font-size-light', prefs.lightFontSize + 'px');
      s.setProperty('--mm-font-size-dark', prefs.darkFontSize + 'px');
      s.setProperty('--mm-font-weight-light', String(prefs.lightFontWeight));
      s.setProperty('--mm-font-weight-dark', String(prefs.darkFontWeight));
      s.setProperty('--mm-head-weight-light', String(prefs.lightHeadWeight));
      s.setProperty('--mm-head-weight-dark', String(prefs.darkHeadWeight));
      s.setProperty('--mm-small-size-light', prefs.lightSmallSize + 'px');
      s.setProperty('--mm-small-size-dark', prefs.darkSmallSize + 'px');
      s.setProperty('--mm-small-weight-light', String(prefs.lightSmallWeight));
      s.setProperty('--mm-small-weight-dark', String(prefs.darkSmallWeight));

      const z = Math.max(0.5, Math.min(1.5, Math.round(Number(prefs.uiZoom || 1) * 10) / 10));
      prefs.uiZoom = z;
      window.__TK_ACCESS__?.apply(prefs);
      s.setProperty('--mm-ui-zoom', String(z));
      s.setProperty('--mm-ui-zoom-inv', String(Math.round((1 / z) * 1000) / 1000));
      const zLbl = document.getElementById('zoomResetBtn');
      if (zLbl) zLbl.textContent = Math.round(z * 100) + '%';
      keeper?.save();
      for (const fn of listeners) fn(Object.assign({}, prefs));
    }

    return {
      ...keeper?.parts,
      getPrefs: () => Object.assign({}, prefs),
      activeSide,
      setPref: (k, v) => {
        prefs[k] = v;
        applyPrefs();
      },
      setZoom: (z) => {
        prefs.uiZoom = Math.max(0.5, Math.min(1.5, Math.round(Number(z || 1) * 10) / 10));
        applyPrefs();
      },
      applyPreset: (presetId, side) => {
        const cfg = TYPO_PRESETS[presetId];
        if (!cfg) return;
        const cap = (side || activeSide()) === 'dark' ? 'dark' : 'light';
        prefs[cap + 'FontSize'] = cfg.fontSize;
        prefs[cap + 'FontWeight'] = cfg.fontWeight;
        prefs[cap + 'HeadWeight'] = cfg.headWeight;
        prefs[cap + 'SmallSize'] = cfg.smallSize;
        prefs[cap + 'SmallWeight'] = cfg.smallWeight;
        applyPrefs();
      },
      resetDefaults: () => {
        Object.assign(prefs, DEFAULT_UI_PREFS, BASE_LOOK);
        applyPrefs();
      },
      subscribe: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      applyPrefs,
    };
  }

  function getUiPrefs() {
    if (window.__TK_UI_PREFS__) return window.__TK_UI_PREFS__;
    const fallback = createFallbackUiPrefs();
    fallback.applyPrefs();
    window.__TK_UI_PREFS__ = fallback;
    return fallback;
  }

  function tagSearchable(el, { tabId, section, label, hint = '', keywords = '' }) {
    const tab = TABS.find((t) => t.id === tabId);
    el.dataset.settingItem = 'true';
    el.dataset.searchTab = tabId;
    el.dataset.searchTabLabel = tab ? tab.label : tabId;
    el.dataset.searchSection = section || '';
    el.dataset.searchLabel = label || '';
    el.dataset.searchHint = hint || '';
    el.dataset.searchKeywords = keywords || '';
    return el;
  }

  function buildLabeledInput(
    doc,
    { id = '', label, value = '', type = 'text', placeholder = '', hint = '', attrs = {} },
  ) {
    const wrap = mk(doc, 'div', 'tk-settings-field');
    const lbl = mk(doc, 'label', 'tk-settings-label', label);
    const inp = mk(doc, 'input');
    inp.type = type;
    inp.value = value;
    if (id) {
      lbl.setAttribute('for', id);
      inp.id = id;
    }
    if (placeholder) inp.placeholder = placeholder;
    if (type === 'password') inp.autocomplete = 'new-password';
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) inp.setAttribute(k, String(v));
    }
    wrap.append(lbl, inp);
    if (hint) {
      const hintEl = mk(doc, 'span', 'tk-settings-hint', hint);
      if (id) {
        hintEl.id = `${id}-hint`;
        inp.setAttribute('aria-describedby', hintEl.id);
      }
      wrap.appendChild(hintEl);
    }
    return { wrap, inp };
  }

  function createConnectionTestControl(
    doc,
    { api, activeControllers, connector, buttonLabel, getPayload, isStartupAware = false },
  ) {
    const wrap = mk(doc, 'div', 'conn-test-bar');
    const row = mk(doc, 'div', 'conn-test-controls');
    const testBtn = mk(doc, 'button', 'tk-settings-btn', buttonLabel);
    testBtn.type = 'button';
    const cancelBtn = mk(doc, 'button', 'tk-settings-btn', 'Cancel');
    cancelBtn.type = 'button';
    cancelBtn.hidden = true;
    const progress = mk(doc, 'progress', 'conn-test-progress');
    progress.hidden = true;
    progress.setAttribute('aria-label', buttonLabel);
    const elapsed = mk(doc, 'span', 'tk-settings-hint conn-test-elapsed');
    elapsed.hidden = true;
    row.append(testBtn, cancelBtn, progress, elapsed);

    const statusEl = mk(doc, 'div', 'conn-test-status');
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    statusEl.setAttribute('aria-atomic', 'true');
    wrap.append(row, statusEl);

    let activeCtrl = null;
    cancelBtn.onclick = () => {
      if (activeCtrl) activeCtrl.abort();
    };

    testBtn.onclick = async () => {
      if (activeCtrl) return;
      const payload = getPayload();
      const ctrl = new AbortController();
      activeCtrl = ctrl;
      activeControllers.add(ctrl);
      testBtn.disabled = true;
      cancelBtn.hidden = false;
      progress.hidden = false;
      elapsed.hidden = false;
      statusEl.className = 'conn-test-status';
      statusEl.textContent = '';

      const maxSec = isStartupAware ? Math.round(Number(payload.startupWaitMs ?? 30_000) / 1000) : 0;
      const startedAt = Date.now();
      const tick = () => {
        const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
        elapsed.textContent =
          isStartupAware && maxSec > 0 ? `Waiting for oMLX startup… ${sec}s / ${maxSec}s` : `Testing… ${sec}s`;
      };
      tick();
      const timer = setInterval(tick, 1000);

      try {
        const res = await api('/api/host/settings/test-connection', {
          method: 'POST',
          body: { connector, ...payload },
          signal: ctrl.signal,
        });
        const msg = res?.message || (res?.ok ? 'Connected.' : 'Connection test failed.');
        statusEl.textContent = msg;
        if (res?.ok) statusEl.className = 'conn-test-status is-ok';
        else if (res?.state === 'not_configured' || res?.state === 'cancelled') {
          statusEl.className = 'conn-test-status is-warn';
        } else {
          statusEl.className = 'conn-test-status is-err';
        }
      } catch (err) {
        if (err?.name === 'AbortError') {
          statusEl.textContent = 'Connection test cancelled.';
          statusEl.className = 'conn-test-status is-warn';
        } else {
          statusEl.textContent = `Test failed: ${err?.message || err}`;
          statusEl.className = 'conn-test-status is-err';
        }
      } finally {
        clearInterval(timer);
        activeControllers.delete(ctrl);
        activeCtrl = null;
        progress.hidden = true;
        elapsed.hidden = true;
        cancelBtn.hidden = true;
        testBtn.disabled = false;
      }
    };

    return wrap;
  }

  function renderAppearanceSection(doc, hostEl) {
    const uiPrefs = getUiPrefs();
    hostEl.textContent = '';
    const prefs = uiPrefs.getPrefs();
    const side = uiPrefs.activeSide();
    const cap = side === 'dark' ? 'dark' : 'light';

    const lost = mk(
      doc,
      'p',
      'tk-settings-hint tk-look-lost',
      'This window can’t keep these choices now, so they go back when it closes.',
    );
    lost.setAttribute('role', 'status');
    lost.hidden = uiPrefs.isKept?.() !== false;

    const modeCard = mk(doc, 'div', 'tk-settings-card');
    modeCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Appearance Mode (⌥⇧T)'));
    const modeRow = mk(doc, 'div', 'tk-settings-chips');
    for (const [m, lbl] of [
      ['auto', 'Auto'],
      ['light', 'Light'],
      ['dark', 'Dark'],
    ]) {
      const b = mk(doc, 'button', 'tk-settings-chip' + (prefs.themeMode === m ? ' active' : ''), lbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', prefs.themeMode === m ? 'true' : 'false');
      b.onclick = () => {
        uiPrefs.setPref('themeMode', m);
        renderAppearanceSection(doc, hostEl);
      };
      modeRow.appendChild(b);
    }
    modeCard.append(
      modeRow,
      mk(doc, 'span', 'tk-settings-hint', 'Follows system color scheme on Auto. Changes at once.'),
    );
    tagSearchable(modeCard, {
      tabId: 'appearance',
      section: 'Theme & Mode',
      label: 'Appearance Mode Auto Light Dark',
      hint: 'Switch between auto, light, and dark color scheme',
      keywords: 'theme mode dark light auto color scheme appearance night day',
    });
    hostEl.append(lost, modeCard);

    const access = window.__TK_ACCESS__?.settingsCards(uiPrefs, () => renderAppearanceSection(doc, hostEl));
    if (access) {
      tagSearchable(access.text, {
        tabId: 'appearance',
        section: 'Accessibility',
        label: 'Text size',
        hint: 'Make words smaller or bigger, from 80% to 200%',
        keywords: 'font larger bigger smaller words read eyes vision accessibility',
      });
      tagSearchable(access.corners, {
        tabId: 'appearance',
        section: 'Theme & Mode',
        label: 'Corners',
        hint: 'Square, slightly rounded or round',
        keywords: 'corner round rounded square radius shape button card pill look',
      });
      tagSearchable(access.letters, {
        tabId: 'appearance',
        section: 'Theme & Mode',
        label: 'Lettering',
        hint: 'Arbux or Device',
        keywords: 'font typeface letters lettering arbux system device standard look',
      });
      tagSearchable(access.signs, {
        tabId: 'appearance',
        section: 'Theme & Mode',
        label: 'Icons',
        hint: 'Emoji in menus, plain, or emoji everywhere',
        keywords: 'icon emoji picture plain colour color symbol look',
      });
      tagSearchable(access.access, {
        tabId: 'appearance',
        section: 'Accessibility',
        label: 'Accessibility view',
        hint: 'Stronger contrast, focus ring, bigger buttons, words beside icons',
        keywords: 'wcag a11y contrast focus target icon labels vision motor keyboard',
      });
      hostEl.append(access.text, access.corners, access.letters, access.signs, access.access);
    }
    const less = window.__TK_LESS__?.settingsCard(() => renderAppearanceSection(doc, hostEl));
    if (less) {
      tagSearchable(less, {
        tabId: 'appearance',
        section: 'Accessibility',
        label: 'Less on screen',
        hint: 'One next step and one part of a screen at a time',
        keywords: 'focus calm quiet simple busy adhd overwhelmed declutter',
      });
      hostEl.append(less);
    }
    const remind = window.__TK_REMINDERS__?.settingsCard();
    if (remind) {
      tagSearchable(remind, {
        tabId: 'appearance',
        section: 'Reminders',
        label: 'Reminders and quiet time',
        hint: 'Turn reminders on, and set when they wait',
        keywords: 'notify notification alert nudge bell snooze do not disturb later due',
      });
      hostEl.append(remind);
    }
    const help = window.__TK_HELP__?.settingsCard();
    if (help) {
      tagSearchable(help, {
        tabId: 'appearance',
        section: 'Help',
        label: 'Help and welcome',
        hint: 'Open help, or show the welcome again',
        keywords: 'how to guide tour tutorial learn start support',
      });
      hostEl.append(help);
    }
    const problems = window.__TK_PROBLEMS__?.settingsCard?.();
    if (problems) {
      tagSearchable(problems, {
        tabId: 'appearance',
        section: 'Help',
        label: 'Check my app, and copy problem report',
        hint: 'Test that everything works, or copy what went wrong',
        keywords: 'health test status backup bug error fault crash broken log support troubleshoot fix',
      });
      hostEl.append(problems);
    }

    const pairsCard = mk(doc, 'div', 'tk-settings-card');
    pairsCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Quick Theme Pairs'));
    const pairRow = mk(doc, 'div', 'tk-settings-chips');
    for (const [lbl, l, d] of [
      ['Blue Cockpit', 'blue-white', 'midnight-slate'],
      ['Reading', 'soft-paper', 'near-black'],
      ['Warm Focus', 'warm-linen', 'deep-forest'],
    ]) {
      const active = prefs.lightTheme === l && prefs.darkTheme === d;
      const b = mk(doc, 'button', 'tk-settings-chip' + (active ? ' active' : ''), lbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
      b.onclick = () => {
        uiPrefs.setPref('lightTheme', l);
        uiPrefs.setPref('darkTheme', d);
        renderAppearanceSection(doc, hostEl);
      };
      pairRow.appendChild(b);
    }
    pairsCard.appendChild(pairRow);
    tagSearchable(pairsCard, {
      tabId: 'appearance',
      section: 'Theme & Mode',
      label: 'Quick Theme Pairs',
      hint: 'Blue Cockpit, Reading, Warm Focus paired light and dark palettes',
      keywords: 'theme pair palette blue cockpit reading warm focus colors',
    });
    hostEl.appendChild(pairsCard);

    const slotsCard = mk(doc, 'div', 'tk-settings-card');
    slotsCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Light & Dark Theme Slots'));
    slotsCard.appendChild(mk(doc, 'span', 'tk-settings-label', 'Light Slot'));
    const lRow = mk(doc, 'div', 'tk-settings-chips');
    for (const [id, lbl] of [
      ['blue-white', 'Blue & White'],
      ['soft-paper', 'Soft Paper'],
      ['warm-linen', 'Warm Linen'],
    ]) {
      const active = prefs.lightTheme === id;
      const b = mk(doc, 'button', 'tk-settings-chip' + (active ? ' active' : ''), lbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
      b.onclick = () => {
        uiPrefs.setPref('lightTheme', id);
        renderAppearanceSection(doc, hostEl);
      };
      lRow.appendChild(b);
    }
    slotsCard.appendChild(lRow);
    slotsCard.appendChild(mk(doc, 'span', 'tk-settings-label', 'Dark Slot'));
    const dRow = mk(doc, 'div', 'tk-settings-chips');
    for (const [id, lbl] of [
      ['midnight-slate', 'Midnight Slate'],
      ['near-black', 'Near Black'],
      ['deep-forest', 'Deep Forest'],
    ]) {
      const active = prefs.darkTheme === id;
      const b = mk(doc, 'button', 'tk-settings-chip' + (active ? ' active' : ''), lbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
      b.onclick = () => {
        uiPrefs.setPref('darkTheme', id);
        renderAppearanceSection(doc, hostEl);
      };
      dRow.appendChild(b);
    }
    slotsCard.appendChild(dRow);
    tagSearchable(slotsCard, {
      tabId: 'appearance',
      section: 'Theme & Mode',
      label: 'Light & Dark Theme Slots',
      hint: 'Blue & White, Soft Paper, Warm Linen, Midnight Slate, Near Black, Deep Forest',
      keywords: 'theme slot light dark palette soft paper warm linen midnight slate near black deep forest',
    });
    hostEl.appendChild(slotsCard);

    const typoCard = mk(doc, 'div', 'tk-settings-card');
    typoCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', `Typography (${side.toUpperCase()} side)`));
    const preRow = mk(doc, 'div', 'tk-settings-chips');
    for (const pid of Object.keys(TYPO_PRESETS)) {
      const b = mk(doc, 'button', 'tk-settings-chip', pid.replace('-', ' '));
      b.type = 'button';
      b.onclick = () => {
        uiPrefs.applyPreset(pid, side);
        renderAppearanceSection(doc, hostEl);
      };
      preRow.appendChild(b);
    }
    typoCard.appendChild(preRow);

    const knobs = [
      ['Body Size', cap + 'FontSize', [12, 13, 14, 15], 'px'],
      ['Body Weight', cap + 'FontWeight', [350, 400, 450, 500], ''],
      ['Heading Weight', cap + 'HeadWeight', [500, 600, 700, 800], ''],
      ['Small Size', cap + 'SmallSize', [10, 11, 12, 13], 'px'],
      ['Small Weight', cap + 'SmallWeight', [400, 500, 600, 700], ''],
    ];
    for (const [lbl, key, vals, unit] of knobs) {
      const r = mk(doc, 'div', 'tk-settings-row');
      r.appendChild(mk(doc, 'span', 'tk-settings-label', lbl));
      const g = mk(doc, 'div', 'tk-settings-chips');
      for (const v of vals) {
        const active = prefs[key] === v;
        const b = mk(doc, 'button', 'tk-settings-chip' + (active ? ' active' : ''), v + unit);
        b.type = 'button';
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
        b.onclick = () => {
          uiPrefs.setPref(key, v);
          renderAppearanceSection(doc, hostEl);
        };
        g.appendChild(b);
      }
      r.appendChild(g);
      typoCard.appendChild(r);
    }
    const resetBtn = mk(doc, 'button', 'tk-settings-chip', '↺ Reset Display Defaults');
    resetBtn.type = 'button';
    resetBtn.onclick = () => {
      uiPrefs.resetDefaults();
      renderAppearanceSection(doc, hostEl);
    };
    typoCard.appendChild(resetBtn);
    tagSearchable(typoCard, {
      tabId: 'appearance',
      section: 'Typography',
      label: 'Typography Presets & Weights',
      hint: 'Body size, body weight, heading weight, small size, small weight per side',
      keywords: 'font typography size weight arbux crisp reading compact heading body text',
    });
    hostEl.appendChild(typoCard);

    const zoomCard = mk(doc, 'div', 'tk-settings-card');
    zoomCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'UI Zoom'));
    const zoomRow = mk(doc, 'div', 'tk-settings-zoom-row');
    const zoomOut = mk(doc, 'button', 'tk-settings-btn', '−');
    zoomOut.type = 'button';
    zoomOut.setAttribute('aria-label', 'Decrease UI zoom');
    const zoomRange = mk(doc, 'input');
    zoomRange.type = 'range';
    zoomRange.min = '50';
    zoomRange.max = '150';
    zoomRange.step = '10';
    zoomRange.value = String(Math.round((prefs.uiZoom || 1) * 100));
    zoomRange.setAttribute('aria-label', 'UI zoom percentage');
    const zoomIn = mk(doc, 'button', 'tk-settings-btn', '+');
    zoomIn.type = 'button';
    zoomIn.setAttribute('aria-label', 'Increase UI zoom');
    const zoomVal = mk(doc, 'span', 'tk-settings-badge', `${Math.round((prefs.uiZoom || 1) * 100)}%`);
    const zoomReset = mk(doc, 'button', 'tk-settings-chip', 'Reset 100%');
    zoomReset.type = 'button';

    const updateZoom = (pct) => {
      const clamped = Math.max(50, Math.min(150, Math.round(pct / 10) * 10));
      uiPrefs.setZoom(clamped / 100);
      zoomRange.value = String(clamped);
      zoomVal.textContent = `${clamped}%`;
    };
    zoomOut.onclick = () => updateZoom(Number(zoomRange.value) - 10);
    zoomIn.onclick = () => updateZoom(Number(zoomRange.value) + 10);
    zoomRange.oninput = () => updateZoom(Number(zoomRange.value));
    zoomReset.onclick = () => updateZoom(100);
    zoomRow.append(zoomOut, zoomRange, zoomIn, zoomVal, zoomReset);
    zoomCard.append(zoomRow, mk(doc, 'span', 'tk-settings-hint', 'Also controlled from the top bar or ⌘+ / ⌘− / ⌘0.'));
    tagSearchable(zoomCard, {
      tabId: 'appearance',
      section: 'Scale & Zoom',
      label: 'UI Zoom',
      hint: 'Adjust interface scaling from 50% to 150%',
      keywords: 'zoom scale magnify display size ui percent',
    });
    hostEl.appendChild(zoomCard);
  }

  function buildShortcutsCard(doc) {
    const card = mk(doc, 'div', 'tk-settings-card');
    card.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Keyboard Shortcuts'));
    const grid = mk(doc, 'div', 'tk-settings-shortcuts');
    for (const [label, keys] of [
      ['Search Settings', '/ or ⌘K'],
      ['Switch Tabs', '← ↑ → ↓'],
      ['Clear Search / Close', 'Esc'],
    ]) {
      const item = mk(doc, 'div', 'tk-settings-shortcut-item');
      item.append(mk(doc, 'span', '', label), mk(doc, 'kbd', '', keys));
      grid.appendChild(item);
    }
    card.appendChild(grid);
    if (window.__TK_ALL_SHORTCUTS__) {
      const all = mk(doc, 'button', 'mm-icon-btn', 'All shortcuts, and one-letter keys on or off');
      all.type = 'button';
      all.onclick = () => window.__TK_ALL_SHORTCUTS__();
      card.appendChild(all);
    }
    tagSearchable(card, {
      tabId: 'general',
      section: 'Keyboard',
      label: 'Keyboard Shortcuts',
      hint: 'Hotkeys for opening Settings, searching, switching tabs, cycling theme, and zoom',
      keywords: 'shortcut hotkey keyboard cmd ctrl escape search zoom theme',
    });
    return card;
  }

  function createSettingsDialog({
    dialog,
    openTrigger = null,
    titleText = 'ThoughtKnot Settings',
    hostApi = null,
    setStatus = () => {},
    existingNodes = null,
    getReadOnlyStatus = () => null,
    onSignInRequest = null,
    changeFastmailKey = null,
  }) {
    if (!dialog) return null;
    const doc = dialog.ownerDocument || document;
    const activeControllers = new Set();
    let activeTab = 'appearance';
    let lastOpener = null;
    let hostFormState = null;
    let isDirty = false;
    let isSaving = false;
    let loadedHostSnap = null;
    let hostAuthNeeded = false;
    // Kept outside the DOM because every snapshot re-renders the read-only tabs, even while the key window is open.
    const keyChange = { busy: false, message: '', tone: '' };

    const titleId = dialog.getAttribute('aria-labelledby') || 'settingsDialogTitle';
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.classList.add('tk-settings-dialog');
    dialog.textContent = '';

    const shell = mk(doc, 'div', 'tk-settings-shell');
    const head = mk(doc, 'div', 'tk-settings-head');
    const headRow = mk(doc, 'div', 'tk-settings-head-row');
    const titleWrap = mk(doc, 'div', 'tk-settings-title-wrap');
    const titleEl = mk(doc, 'h1', 'tk-settings-title', titleText);
    titleEl.id = titleId;
    const modeBadge = mk(doc, 'span', 'tk-settings-badge', hostApi ? 'Host & Local' : 'MCP · Read-Only Secrets');
    titleWrap.append(titleEl, modeBadge);

    const closeTopBtn = mk(doc, 'button', 'tk-settings-btn', '✕ Close');
    closeTopBtn.type = 'button';
    closeTopBtn.setAttribute('aria-label', 'Close Settings');
    headRow.append(titleWrap, closeTopBtn);

    const searchWrap = mk(doc, 'div', 'tk-settings-search-wrap');
    const searchIcon = mk(doc, 'span', 'tk-settings-search-icon', '🔍');
    searchIcon.setAttribute('aria-hidden', 'true');
    const searchInput = mk(doc, 'input', 'tk-settings-search');
    searchInput.type = 'search';
    searchInput.placeholder = 'Search settings… (/ or ⌘K)';
    searchInput.setAttribute('aria-label', 'Search settings across all categories');
    const searchClearBtn = mk(doc, 'button', 'tk-settings-btn tk-settings-search-clear', 'Clear');
    searchClearBtn.type = 'button';
    searchClearBtn.hidden = true;
    searchWrap.append(searchIcon, searchInput, searchClearBtn);
    head.append(headRow, searchWrap);

    const body = mk(doc, 'div', 'tk-settings-body');
    const rail = mk(doc, 'div', 'tk-settings-rail');
    rail.setAttribute('role', 'tablist');
    rail.setAttribute('data-tk-menu', '');
    rail.setAttribute('aria-label', 'Settings categories');

    const panelsWrap = mk(doc, 'div', 'tk-settings-panels');
    const tabBtns = new Map();
    const tabPanels = new Map();
    const tabCounts = new Map();

    for (const tab of TABS) {
      const tb = mk(doc, 'button', 'tk-settings-tab');
      tb.type = 'button';
      tb.id = `tk-set-tab-${tab.id}`;
      tb.setAttribute('role', 'tab');
      tb.setAttribute('aria-controls', `tk-set-panel-${tab.id}`);
      tb.setAttribute('aria-selected', tab.id === activeTab ? 'true' : 'false');
      tb.setAttribute('tabindex', tab.id === activeTab ? '0' : '-1');

      const lblSpan = mk(doc, 'span', 'tk-settings-tab-label', `${tab.icon} ${tab.label}`);
      const cntSpan = mk(doc, 'span', 'tk-settings-tab-count', '');
      cntSpan.hidden = true;
      tb.append(lblSpan, cntSpan);

      const panel = mk(doc, 'section', 'tk-settings-panel');
      panel.id = `tk-set-panel-${tab.id}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tb.id);
      panel.setAttribute('tabindex', '0');
      panel.hidden = tab.id !== activeTab;

      const pHead = mk(doc, 'div', 'tk-settings-panel-head');
      pHead.appendChild(mk(doc, 'h2', '', `${tab.icon} ${tab.label}`));
      panel.appendChild(pHead);

      rail.appendChild(tb);
      panelsWrap.appendChild(panel);
      tabBtns.set(tab.id, tb);
      tabPanels.set(tab.id, panel);
      tabCounts.set(tab.id, cntSpan);

      tb.onclick = () => {
        selectTab(tab.id, { focusTab: false });
        if (searchInput.value.trim()) {
          panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      };
    }

    const emptyState = mk(doc, 'div', 'tk-settings-empty');
    emptyState.hidden = true;
    const emptyMsg = mk(doc, 'p', 'tk-settings-hint', '');
    const emptyClear = mk(doc, 'button', 'tk-settings-btn', 'Clear search');
    emptyClear.type = 'button';
    emptyState.append(emptyMsg, emptyClear);
    panelsWrap.appendChild(emptyState);

    body.append(rail, panelsWrap);

    // Sticky footer (save feedback for host-backed settings)
    const foot = mk(doc, 'div', 'tk-settings-foot');
    const footStatus = mk(doc, 'span', 'tk-settings-foot-status', 'Appearance changes apply immediately.');
    footStatus.setAttribute('role', 'status');
    footStatus.setAttribute('aria-live', 'polite');
    const footActions = mk(doc, 'div', 'tk-settings-foot-actions');
    const closeFootBtn = mk(doc, 'button', 'tk-settings-btn', 'Close');
    closeFootBtn.type = 'button';
    const saveBtn = mk(doc, 'button', 'tk-settings-btn is-primary', 'Save Encrypted Settings');
    saveBtn.type = 'button';
    saveBtn.hidden = true;
    footActions.append(closeFootBtn, saveBtn);
    foot.append(footStatus, footActions);

    shell.append(head, body, foot);
    dialog.appendChild(shell);

    // Mount permanent sections for each tab
    const appearanceHost = mk(doc, 'div', 'tk-settings-panel');
    appearanceHost.id = existingNodes?.displaySection ? 'settingsDisplayHost' : 'settingsDisplaySection';
    if (existingNodes?.displaySection) {
      appearanceHost.appendChild(existingNodes.displaySection);
    }
    tabPanels.get('appearance').appendChild(appearanceHost);

    const languageHost = mk(doc, 'div', 'tk-settings-panel tk-language');
    tabPanels.get('language').append(languageHost);
    const renderLanguage = () => {
      window.__TK_LANGUAGE__?.renderSettings(languageHost, {
        doc,
        tagSearchable,
        tell: setFootStatus,
        drawn: () => searchInput.value.trim() && applySearch(),
      });
    };

    const generalHost = mk(doc, 'div', 'tk-settings-panel');
    tabPanels.get('general').append(generalHost, buildShortcutsCard(doc));

    const vaultHost = mk(doc, 'div', 'tk-settings-panel');
    if (existingNodes?.systemSection) {
      tagSearchable(existingNodes.systemSection, {
        tabId: 'vault',
        section: 'Vault, Backup & Sync',
        label: 'Vault Status Backup Sync Version History',
        hint: 'Embedded SQLCipher 4 vault status, encrypted snapshots, sync, and history diffs',
        keywords: 'vault sqlcipher backup snapshot sync refresh history versions database encrypted',
      });
      vaultHost.appendChild(existingNodes.systemSection);
    }
    const vaultHostCard = mk(doc, 'div', 'tk-settings-panel');
    vaultHost.appendChild(vaultHostCard);
    tabPanels.get('vault').appendChild(vaultHost);

    const connectorsHost = mk(doc, 'div', 'tk-settings-panel');
    const connectorsMcpCard = mk(doc, 'div', 'tk-settings-card');
    if (existingNodes?.connList) {
      connectorsMcpCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Connection Status & Live Tests'));
      connectorsMcpCard.appendChild(existingNodes.connList);
      connectorsMcpCard.hidden = false;
      tagSearchable(connectorsMcpCard, {
        tabId: 'connectors',
        section: 'Connection Tests',
        label: 'Test oMLX Fastmail SQLCipher Connections',
        hint: 'Run live connection checks against configured endpoints',
        keywords: 'test connection omlx fastmail sqlcipher health check endpoint status',
      });
    }
    tabPanels.get('connectors').append(connectorsHost);
    if (existingNodes?.connList) tabPanels.get('connectors').appendChild(connectorsMcpCard);

    const securityHost = mk(doc, 'div', 'tk-settings-panel');
    tabPanels.get('security').appendChild(securityHost);

    function abortActiveTests() {
      for (const ctrl of activeControllers) ctrl.abort();
      activeControllers.clear();
    }

    function setFootStatus(msg, tone = '') {
      footStatus.textContent = msg;
      footStatus.className = 'tk-settings-foot-status' + (tone ? ` is-${tone}` : '');
    }

    function markDirty(dirty) {
      isDirty = Boolean(dirty);
      if (!hostFormState) return;
      saveBtn.disabled = isSaving || !isDirty;
      if (isSaving) setFootStatus('Sealing settings…');
      else if (isDirty) setFootStatus('Unsaved changes to thoughtknot.json / secrets.sealed.json.', 'dirty');
      else setFootStatus('All host settings saved. Appearance changes apply immediately.', 'ok');
    }

    function selectTab(id, { focusTab = false } = {}) {
      if (!tabPanels.has(id)) return;
      activeTab = id;
      for (const tab of TABS) {
        const selected = tab.id === id;
        const tb = tabBtns.get(tab.id);
        tb.setAttribute('aria-selected', selected ? 'true' : 'false');
        tb.setAttribute('tabindex', selected ? '0' : '-1');
        if (selected && focusTab) tb.focus();
        if (!searchInput.value.trim()) {
          tabPanels.get(tab.id).hidden = !selected;
        }
      }
    }

    function updateOrientation() {
      const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 720;
      rail.setAttribute('aria-orientation', isNarrow ? 'horizontal' : 'vertical');
    }

    function applySearch() {
      const q = searchInput.value;
      const active = q.trim().length > 0;
      searchClearBtn.hidden = !active;
      let totalHits = 0;

      for (const tab of TABS) {
        const panel = tabPanels.get(tab.id);
        const items = [...panel.querySelectorAll('[data-setting-item="true"]')];
        let tabHits = 0;
        for (const item of items) {
          const hit = matchesSearchQuery(
            {
              tabLabel: item.dataset.searchTabLabel,
              section: item.dataset.searchSection,
              label: item.dataset.searchLabel,
              hint: item.dataset.searchHint,
              keywords: item.dataset.searchKeywords,
            },
            q,
          );
          item.classList.toggle('tk-settings-search-hit-hidden', active && !hit);
          if (hit) tabHits += 1;
        }
        const tb = tabBtns.get(tab.id);
        const cnt = tabCounts.get(tab.id);
        if (active) {
          cnt.textContent = String(tabHits);
          cnt.hidden = false;
          tb.classList.toggle('is-search-empty', tabHits === 0);
          panel.hidden = tabHits === 0;
        } else {
          cnt.hidden = true;
          tb.classList.remove('is-search-empty');
          panel.hidden = tab.id !== activeTab;
        }
        totalHits += tabHits;
      }

      emptyState.hidden = !(active && totalHits === 0);
      if (active && totalHits === 0) {
        emptyMsg.textContent = `No settings match "${q.trim()}". Try theme, font, zoom, backup, sqlcipher, fastmail, omlx, tls, or passkey.`;
      }
    }

    function clearSearch() {
      searchInput.value = '';
      applySearch();
      searchInput.focus();
    }

    function renderAppearance() {
      const mount = existingNodes?.displaySection || appearanceHost;
      renderAppearanceSection(doc, mount);
      if (searchInput.value.trim()) applySearch();
    }

    async function runFastmailKeyChange() {
      if (keyChange.busy) return;
      const show = (busy, message, tone) => {
        Object.assign(keyChange, { busy, message, tone });
        for (const node of dialog.querySelectorAll('.tk-key-change')) paintKeyChange(node);
        setStatus(message);
      };
      show(true, 'Look for the ThoughtKnot window on your Mac and paste the new key there.', '');
      try {
        const res = await changeFastmailKey();
        const message = res?.message || 'No answer from ThoughtKnot. Check the key status and try again.';
        show(false, message, res?.ok ? 'is-ok' : 'is-warn');
      } catch (err) {
        show(false, `Key not changed: ${err?.message || err}`, 'is-warn');
      }
    }

    function paintKeyChange(node) {
      const btn = node.querySelector('button');
      const note = node.querySelector('.tk-key-change-status');
      const configured = Boolean(getReadOnlyStatus()?.fastmailConfigured);
      btn.textContent = keyChange.busy ? 'Waiting for your Mac…' : configured ? 'Change key' : 'Add key';
      btn.setAttribute('aria-disabled', keyChange.busy ? 'true' : 'false');
      note.textContent = keyChange.message;
      note.className = `tk-settings-hint tk-key-change-status ${keyChange.tone}`.trim();
    }

    function buildKeyChange() {
      const node = mk(doc, 'div', 'tk-settings-field tk-key-change');
      const row = mk(doc, 'div', 'tk-settings-row');
      const configured = Boolean(getReadOnlyStatus()?.fastmailConfigured);
      const right = mk(doc, 'div', 'tk-settings-row');
      const btn = mk(doc, 'button', 'tk-settings-btn');
      btn.type = 'button';
      btn.setAttribute('aria-describedby', 'tk-key-change-status');
      btn.onclick = () => void runFastmailKeyChange();
      right.append(
        mk(doc, 'span', `tk-settings-badge${configured ? ' is-ok' : ''}`, configured ? 'Configured ✓' : 'Not set'),
        btn,
      );
      row.append(mk(doc, 'span', 'tk-settings-label', 'Fastmail API Token'), right);
      const note = mk(doc, 'span', 'tk-settings-hint tk-key-change-status');
      note.id = 'tk-key-change-status';
      note.setAttribute('role', 'status');
      node.append(row, note);
      paintKeyChange(node);
      return node;
    }

    function renderReadOnlyHostTabs(reasonText = '') {
      hostFormState = null;
      saveBtn.hidden = true;
      connectorsMcpCard.hidden = false;
      const ro = getReadOnlyStatus() || {};
      modeBadge.textContent = hostAuthNeeded ? 'Sign In Required for Host Settings' : 'MCP · Read-Only Secrets';

      // General & Workspace (read-only)
      generalHost.textContent = '';
      const genCard = mk(doc, 'div', 'tk-settings-card');
      genCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Workspace Preferences'));
      const stepRow = mk(doc, 'div', 'tk-settings-row');
      stepRow.appendChild(mk(doc, 'span', 'tk-settings-label', 'Double-click to step into nested containers'));
      const stepVal = ro.stepInOnDoubleClick === undefined ? 'Managed on host' : ro.stepInOnDoubleClick ? 'On' : 'Off';
      stepRow.appendChild(mk(doc, 'span', 'tk-settings-badge', stepVal));
      genCard.append(
        stepRow,
        mk(
          doc,
          'span',
          'tk-settings-hint',
          reasonText ||
            'Workspace root folder and interaction settings are edited on the local ThoughtKnot host (127.0.0.1:8787 → Settings).',
        ),
      );
      if (hostAuthNeeded && typeof onSignInRequest === 'function') {
        const signInBtn = mk(doc, 'button', 'tk-settings-btn is-primary', 'Sign In to Edit Host Settings');
        signInBtn.type = 'button';
        signInBtn.onclick = () => onSignInRequest();
        genCard.appendChild(signInBtn);
      }
      tagSearchable(genCard, {
        tabId: 'general',
        section: 'Workspace',
        label: 'Vault Root Folder & Nested Container Step-In',
        hint: 'Workspace root folder and double-click step-in preference',
        keywords: 'vault root folder workspace general step in double click nested container',
      });
      generalHost.appendChild(genCard);

      // Vault host status card (only when no existingNodes.systemSection)
      vaultHostCard.textContent = '';
      if (!existingNodes?.systemSection) {
        const vCard = mk(doc, 'div', 'tk-settings-card');
        vCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Vault Status'));
        vCard.appendChild(
          mk(
            doc,
            'p',
            'tk-settings-hint',
            'ThoughtKnot runs on embedded SQLCipher 4 with encrypted dual-tier backups. Open the unified workspace (/app) for live Backup, Sync, and Version History controls.',
          ),
        );
        tagSearchable(vCard, {
          tabId: 'vault',
          section: 'Vault, Backup & Sync',
          label: 'Vault Status Backup Sync Version History',
          hint: 'Embedded SQLCipher 4 vault status and backup controls',
          keywords: 'vault sqlcipher backup snapshot sync history database encrypted',
        });
        vaultHostCard.appendChild(vCard);
      }

      // Connectors (read-only summary alongside live connList)
      connectorsHost.textContent = '';
      if (!existingNodes?.connList) {
        const cCard = mk(doc, 'div', 'tk-settings-card');
        cCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Endpoints & Connectors'));
        cCard.appendChild(
          mk(
            doc,
            'p',
            'tk-settings-hint',
            reasonText || 'Sign in to view or edit SQLCipher, oMLX Vision, Fastmail JMAP, and Tier 1 skip markers.',
          ),
        );
        tagSearchable(cCard, {
          tabId: 'connectors',
          section: 'Connectors & Endpoints',
          label: 'SQLCipher oMLX Fastmail Endpoints',
          hint: 'Connector URLs, Fastmail mailbox, and Tier 1 skip markers',
          keywords: 'sqlcipher omlx fastmail jmap endpoint url mailbox tier1 skip markers',
        });
        connectorsHost.appendChild(cCard);
      } else {
        const summaryCard = mk(doc, 'div', 'tk-settings-card');
        summaryCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Configured Endpoints (Read-Only)'));
        const rows = [
          ['oMLX Vision URL', ro.omlxUrl || 'http://127.0.0.1:8080/v1'],
          ['Fastmail Mailbox', ro.fastmailMailbox || 'References'],
          ['Database', ro.sqlcipherUrl ? ro.sqlcipherUrl : 'Embedded SQLCipher 4'],
        ];
        for (const [k, v] of rows) {
          const r = mk(doc, 'div', 'tk-settings-row');
          r.append(mk(doc, 'span', 'tk-settings-label', k), mk(doc, 'span', 'tk-settings-hint', String(v)));
          summaryCard.appendChild(r);
        }
        summaryCard.appendChild(
          mk(
            doc,
            'span',
            'tk-settings-hint',
            'Endpoint editing is host-only. Use the live Test buttons below to check connectivity.',
          ),
        );
        tagSearchable(summaryCard, {
          tabId: 'connectors',
          section: 'Endpoints',
          label: 'oMLX Vision Fastmail SQLCipher Endpoints',
          hint: 'Read-only endpoint summary for connectors',
          keywords: 'sqlcipher omlx fastmail jmap endpoint url mailbox startup wait tier1 markers',
        });
        connectorsHost.appendChild(summaryCard);
      }

      // Security & Secrets (STRICT READ-ONLY in MCP!)
      securityHost.textContent = '';
      const canChangeKey = !hostApi && typeof changeFastmailKey === 'function';
      const secBanner = mk(doc, 'div', 'tk-settings-callout');
      secBanner.textContent =
        reasonText ||
        (canChangeKey
          ? 'Keys never cross MCP. Change key opens a window on your Mac, and the new key is encrypted there. For TLS, passkeys and other secrets, open the local ThoughtKnot host (http://127.0.0.1:8787) → Settings.'
          : 'Encrypted secrets, TLS keys, and Passkeys are strictly host-only and never cross MCP. Open the local ThoughtKnot host (http://127.0.0.1:8787) → Settings to edit sealed credentials.');
      tagSearchable(secBanner, {
        tabId: 'security',
        section: 'Privacy Boundary',
        label: 'Host-Only Secrets Privacy Boundary',
        hint: 'Encrypted connector secrets and passkeys never cross MCP',
        keywords: 'security secret mcp boundary privacy keychain sealed host only',
      });
      securityHost.appendChild(secBanner);

      const secCard = mk(doc, 'div', 'tk-settings-card');
      secCard.appendChild(
        mk(doc, 'h3', 'tk-settings-card-title', `Security & Secrets Status${canChangeKey ? '' : ' (Read-Only)'}`),
      );
      if (existingNodes?.appMeta) {
        secCard.appendChild(existingNodes.appMeta);
      }
      const statusPairs = [
        [
          'Secrets Vault (secrets.sealed.json)',
          ro.locked ? 'Locked (Keychain unavailable)' : ro.hasSealedFile ? 'Sealed (AES-256-GCM)' : 'Ready',
        ],
        ['Local HTTPS (TLS)', ro.tlsConfigured ? 'Configured 🔒' : 'HTTP Loopback / Unconfigured'],
        ...(canChangeKey ? [] : [['Fastmail API Token', ro.fastmailConfigured ? 'Configured ✓' : 'Not set']]),
        ['SQLCipher Bearer Token', ro.sqlcipherConfigured ? 'Configured ✓' : 'Not set'],
        ['oMLX Local API Key', ro.omlxConfigured ? 'Configured ✓' : 'Local / Optional'],
        ['Passkeys (WebAuthn)', 'Host-only (open local host)'],
      ];
      if (canChangeKey) secCard.appendChild(buildKeyChange());
      for (const [label, val] of statusPairs) {
        const r = mk(doc, 'div', 'tk-settings-row');
        const cls =
          val.includes('✓') || val.includes('🔒') || val.includes('Sealed')
            ? 'is-ok'
            : val.includes('Locked')
              ? 'is-warn'
              : '';
        r.append(mk(doc, 'span', 'tk-settings-label', label), mk(doc, 'span', `tk-settings-badge ${cls}`, val));
        secCard.appendChild(r);
      }
      if (hostAuthNeeded && typeof onSignInRequest === 'function') {
        const signInBtn = mk(doc, 'button', 'tk-settings-btn is-primary', 'Sign In to Manage Secrets & Passkeys');
        signInBtn.type = 'button';
        signInBtn.onclick = () => onSignInRequest();
        secCard.appendChild(signInBtn);
      }
      tagSearchable(secCard, {
        tabId: 'security',
        section: 'Encrypted App Secrets',
        label: 'TLS Secrets Vault Fastmail SQLCipher oMLX Keychain Passkeys Status',
        hint: 'Read-only configured and locked indicators for secrets.sealed.json, TLS, and passkeys',
        keywords:
          'tls https certificate secret sealed keychain fastmail sqlcipher omlx passkey webauthn locked configured',
      });
      securityHost.appendChild(secCard);

      setFootStatus(
        hostAuthNeeded
          ? 'Sign in to edit host-backed settings.'
          : 'Appearance saves locally; secrets are read-only over MCP.',
      );
      if (searchInput.value.trim()) applySearch();
    }

    function renderHostForm(snap) {
      abortActiveTests();
      loadedHostSnap = snap;
      hostAuthNeeded = false;
      modeBadge.textContent = 'Host & Local';
      const cfg = snap.settings || {};
      const secrets = snap.secrets || {};
      const secretInputs = new Map();
      const pendingClears = new Set();

      // General & Workspace
      generalHost.textContent = '';
      const genCard = mk(doc, 'div', 'tk-settings-card');
      genCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Workspace & Interaction'));
      const fVault = buildLabeledInput(doc, {
        id: 'settings-vault-root',
        label: 'Vault Root Folder',
        value: cfg.vaultRoot || '',
        placeholder: '~/.thoughtknot/vault',
        hint: 'Path where your local ThoughtKnot encrypted vault files live.',
      });
      tagSearchable(fVault.wrap, {
        tabId: 'general',
        section: 'Workspace',
        label: 'Vault Root Folder',
        hint: 'Local directory for ThoughtKnot vault data',
        keywords: 'vault root folder path directory workspace general',
      });
      const fStepInWrap = mk(doc, 'label', 'tk-settings-checkbox');
      const fStepIn = mk(doc, 'input');
      fStepIn.type = 'checkbox';
      fStepIn.checked = Boolean(cfg.stepInOnDoubleClick);
      fStepInWrap.append(fStepIn, mk(doc, 'span', 'tk-settings-label', 'Double-click to step into nested containers'));
      tagSearchable(fStepInWrap, {
        tabId: 'general',
        section: 'Interaction',
        label: 'Double-click to step into nested containers',
        hint: 'stepInOnDoubleClick navigation behavior',
        keywords: 'double click step in nested container navigation general interaction',
      });
      genCard.append(fVault.wrap, fStepInWrap);
      generalHost.appendChild(genCard);

      // Vault status supplement (on / where MCP systemSection isn't present)
      vaultHostCard.textContent = '';
      if (!existingNodes?.systemSection) {
        const vCard = mk(doc, 'div', 'tk-settings-card');
        vCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Vault Status'));
        const badgeRow = mk(doc, 'div', 'tk-settings-row');
        badgeRow.appendChild(mk(doc, 'span', 'tk-settings-label', 'Storage Backend'));
        badgeRow.appendChild(mk(doc, 'span', 'tk-settings-badge is-ok', 'Embedded SQLCipher 4'));
        vCard.append(
          badgeRow,
          mk(
            doc,
            'span',
            'tk-settings-hint',
            'Non-secret settings save to thoughtknot.json. Use /app for Backup, Sync, and Version History controls.',
          ),
        );
        tagSearchable(vCard, {
          tabId: 'vault',
          section: 'Vault, Backup & Sync',
          label: 'Vault Status Backup Sync SQLCipher',
          hint: 'Embedded SQLCipher 4 backend and dual-tier backups',
          keywords: 'vault sqlcipher backup snapshot sync refresh history database encrypted',
        });
        vaultHostCard.appendChild(vCard);
      }

      // Connectors & Endpoints
      connectorsMcpCard.hidden = true;
      connectorsHost.textContent = '';
      const endCard = mk(doc, 'div', 'tk-settings-card');
      endCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Database & Local AI Endpoints'));
      const remoteSqlCipherUrl = String(cfg.sqlcipherUrl || '').trim();
      const hasRemoteSqlCipher = remoteSqlCipherUrl.length > 0;
      let fSqlUrl = null;
      const sqlBlock = mk(doc, 'div', 'tk-settings-field');
      if (hasRemoteSqlCipher) {
        fSqlUrl = buildLabeledInput(doc, {
          id: 'settings-sqlcipher-url',
          label: 'SQLCipher Daemon URL',
          value: remoteSqlCipherUrl,
          placeholder: 'http://127.0.0.1:8788',
          hint: 'Legacy remote HTTP daemon URL for live Mission stores (embedded SQLCipher 4 runs automatically when cleared).',
        });
        const testSqlCipher = createConnectionTestControl(doc, {
          api: hostApi,
          activeControllers,
          connector: 'sqlcipher',
          buttonLabel: 'Test SQLCipher Connection',
          getPayload: () => ({
            url: fSqlUrl.inp.value.trim(),
            token: secretInputs.get('sqlcipherToken')?.value.trim() || undefined,
            useSavedSecret: !pendingClears.has('sqlcipherToken'),
          }),
        });
        sqlBlock.append(fSqlUrl.wrap, testSqlCipher);
        tagSearchable(sqlBlock, {
          tabId: 'connectors',
          section: 'Database & Local AI',
          label: 'SQLCipher Daemon URL',
          hint: 'Legacy remote endpoint and Test SQLCipher Connection check',
          keywords: 'sqlcipher daemon url database encrypted port 8788 test connection',
        });
      } else {
        const dbRow = mk(doc, 'div', 'tk-settings-row');
        dbRow.append(
          mk(doc, 'span', 'tk-settings-label', 'Database'),
          mk(doc, 'span', 'tk-settings-badge is-ok', 'Embedded SQLCipher 4 (active locally)'),
        );
        sqlBlock.append(
          dbRow,
          mk(doc, 'span', 'tk-settings-hint', 'Encrypted local SQLCipher 4 runs automatically inside ThoughtKnot.'),
        );
        tagSearchable(sqlBlock, {
          tabId: 'connectors',
          section: 'Database & Local AI',
          label: 'Database Embedded SQLCipher 4 (active locally)',
          hint: 'Local encrypted database runs automatically inside ThoughtKnot',
          keywords: 'sqlcipher database embedded local encrypted',
        });
      }

      const fOmlxUrl = buildLabeledInput(doc, {
        id: 'settings-omlx-url',
        label: 'Local oMLX Vision URL',
        value: cfg.omlxUrl || 'http://127.0.0.1:8080/v1',
        placeholder: 'http://127.0.0.1:8080/v1',
      });
      const fOmlxWait = buildLabeledInput(doc, {
        id: 'settings-omlx-wait',
        label: 'oMLX Startup Wait (seconds)',
        value: String(cfg.omlxStartupWaitSec ?? 30),
        type: 'number',
        hint: 'Wait up to this many seconds if oMLX is starting or loading a model.',
        attrs: { min: 0, max: 120, step: 5 },
      });
      const testOmlx = createConnectionTestControl(doc, {
        api: hostApi,
        activeControllers,
        connector: 'omlx',
        buttonLabel: 'Test oMLX Connection',
        isStartupAware: true,
        getPayload: () => {
          const parsedSec = Number(fOmlxWait.inp.value.trim());
          const waitSec = Number.isFinite(parsedSec) ? Math.max(0, Math.min(120, Math.round(parsedSec))) : 30;
          return {
            url: fOmlxUrl.inp.value.trim(),
            token: secretInputs.get('omlxApiKey')?.value.trim() || undefined,
            useSavedSecret: !pendingClears.has('omlxApiKey'),
            startupWaitMs: waitSec * 1000,
          };
        },
      });
      const omlxBlock = mk(doc, 'div', 'tk-settings-field');
      omlxBlock.append(fOmlxUrl.wrap, fOmlxWait.wrap, testOmlx);
      tagSearchable(omlxBlock, {
        tabId: 'connectors',
        section: 'Database & Local AI',
        label: 'Local oMLX Vision URL & Startup Wait',
        hint: 'Local vision OCR endpoint, startup timeout, and Test oMLX Connection button',
        keywords: 'omlx vision ocr ai local url startup wait timeout test connection',
      });
      endCard.append(sqlBlock, omlxBlock);
      connectorsHost.appendChild(endCard);

      const fmCard = mk(doc, 'div', 'tk-settings-card');
      fmCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Fastmail References Capture'));
      const fMailbox = buildLabeledInput(doc, {
        id: 'settings-fastmail-mailbox',
        label: 'Fastmail Mailbox / Label',
        value: cfg.fastmailMailbox || 'References',
        placeholder: 'References',
      });
      const fJmapUrl = buildLabeledInput(doc, {
        id: 'settings-fastmail-url',
        label: 'Fastmail JMAP Session URL',
        value: cfg.fastmailSessionUrl || 'https://api.fastmail.com/jmap/session',
        placeholder: 'https://api.fastmail.com/jmap/session',
      });
      const testFastmail = createConnectionTestControl(doc, {
        api: hostApi,
        activeControllers,
        connector: 'fastmail',
        buttonLabel: 'Test Fastmail Connection',
        getPayload: () => ({
          url: fJmapUrl.inp.value.trim(),
          mailbox: fMailbox.inp.value.trim(),
          token: secretInputs.get('fastmailToken')?.value.trim() || undefined,
          useSavedSecret: !pendingClears.has('fastmailToken'),
        }),
      });
      const fmBlock = mk(doc, 'div', 'tk-settings-field');
      fmBlock.append(fMailbox.wrap, fJmapUrl.wrap, testFastmail);
      tagSearchable(fmBlock, {
        tabId: 'connectors',
        section: 'Fastmail Capture',
        label: 'Fastmail Mailbox / Label & JMAP Session URL',
        hint: 'Fastmail references intake mailbox, JMAP URL, and Test Fastmail Connection button',
        keywords: 'fastmail jmap email mailbox label references capture test connection',
      });
      const fMarkers = buildLabeledInput(doc, {
        id: 'settings-tier1-markers',
        label: 'Extra Tier 1 Skip Markers (comma-separated)',
        value: Array.isArray(cfg.tier1Markers) ? cfg.tier1Markers.join(', ') : '',
        placeholder: 'e.g. family trust, clinic',
        hint: 'Messages matching Tier 1 markers are skipped when pulling into Tier 2 research/.',
      });
      tagSearchable(fMarkers.wrap, {
        tabId: 'connectors',
        section: 'Fastmail Capture',
        label: 'Extra Tier 1 Skip Markers',
        hint: 'Comma-separated keywords skipped during Tier 2 intake',
        keywords: 'tier1 private skip markers filter fastmail privacy',
      });
      fmCard.append(fmBlock, fMarkers.wrap);
      connectorsHost.appendChild(fmCard);

      // Security & Secrets
      securityHost.textContent = '';
      if (snap.locked) {
        const lockedCallout = mk(
          doc,
          'div',
          'tk-settings-callout is-warn',
          'Existing secrets.sealed.json is locked (master key unavailable in Keychain). Saving a new secret requires Keychain access.',
        );
        securityHost.appendChild(lockedCallout);
      }

      const tlsCard = mk(doc, 'div', 'tk-settings-card');
      tlsCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', 'Local HTTPS (TLS)'));
      const tlsRow = mk(doc, 'div', 'tk-settings-row');
      tlsRow.appendChild(mk(doc, 'span', 'tk-settings-label', 'Transport Status'));
      tlsRow.appendChild(
        mk(
          doc,
          'span',
          'tk-settings-badge' + (snap.tlsEnabled ? ' is-ok' : ''),
          snap.tlsEnabled ? 'HTTPS Active 🔒' : 'HTTP Loopback',
        ),
      );
      const fTlsCert = buildLabeledInput(doc, {
        id: 'settings-tls-cert',
        label: 'TLS Certificate Path (.pem)',
        value: cfg.tlsCertPath || '',
        placeholder: '~/.config/thoughtknot/tls/thoughtknot-cert.pem',
      });
      const fTlsKey = buildLabeledInput(doc, {
        id: 'settings-tls-key',
        label: 'TLS Private Key Path (.pem, mode 0600)',
        value: cfg.tlsKeyPath || '',
        placeholder: '~/.config/thoughtknot/tls/thoughtknot-key.pem',
        hint: 'Run "npm run tls-init --workspace packages/thoughtknot" to generate a local certificate, then restart ThoughtKnot.',
      });
      tlsCard.append(tlsRow, fTlsCert.wrap, fTlsKey.wrap);
      tagSearchable(tlsCard, {
        tabId: 'security',
        section: 'Local HTTPS (TLS)',
        label: 'Local HTTPS (TLS) Certificate & Private Key',
        hint: 'Transport status, PEM certificate path, and private key path',
        keywords: 'tls https ssl certificate pem key loopback security transport',
      });
      securityHost.appendChild(tlsCard);

      const secSecrets = mk(doc, 'div', 'tk-settings-card');
      secSecrets.appendChild(
        mk(doc, 'h3', 'tk-settings-card-title', 'Encrypted App Secrets (AES-256-GCM · Keychain Master Key)'),
      );
      if (existingNodes?.appMeta) {
        secSecrets.appendChild(existingNodes.appMeta);
      }
      secSecrets.appendChild(
        mk(
          doc,
          'span',
          'tk-settings-hint',
          'All connector secrets are sealed in secrets.sealed.json with one master key in macOS Keychain — separate from Tier 1 private/ and never sent to AI or MCP tools.',
        ),
      );

      const showSqlCipherSecret = hasRemoteSqlCipher || Boolean(secrets.sqlcipherToken?.configured);
      const builtinSecretMeta = SECRET_META.filter((m) => m.key !== 'sqlcipherToken' || showSqlCipherSecret);
      const extraKeys = Object.keys(secrets).filter((k) => !SECRET_META.some((m) => m.key === k));
      const allSecretRows = [
        ...builtinSecretMeta,
        ...extraKeys.map((key) => ({
          key,
          label: `Custom Secret: ${key}`,
          placeholder: `Replace ${key}…`,
          keywords: `custom secret ${key} sealed keychain rotate clear`,
        })),
      ];

      for (const meta of allSecretRows) {
        const info = secrets[meta.key] || { configured: false, updatedAt: null };
        const row = mk(doc, 'div', 'tk-settings-secret-row');
        const headRowS = mk(doc, 'div', 'tk-settings-secret-head');
        headRowS.appendChild(mk(doc, 'span', 'tk-settings-label', meta.label));
        const rightWrap = mk(doc, 'div', 'tk-settings-chips');
        const badge = mk(
          doc,
          'span',
          'tk-settings-badge' + (info.configured ? ' is-ok' : ''),
          info.configured ? 'Configured ✓' : 'Not set',
        );
        rightWrap.appendChild(badge);
        if (info.configured) {
          const clearBtn = mk(doc, 'button', 'tk-settings-chip', 'Clear');
          clearBtn.type = 'button';
          clearBtn.onclick = () => {
            if (pendingClears.has(meta.key)) {
              pendingClears.delete(meta.key);
              badge.textContent = 'Configured ✓';
              badge.className = 'tk-settings-badge is-ok';
              clearBtn.textContent = 'Clear';
            } else {
              pendingClears.add(meta.key);
              badge.textContent = 'Will clear on save';
              badge.className = 'tk-settings-badge is-warn';
              clearBtn.textContent = 'Undo';
            }
            markDirty(true);
          };
          rightWrap.appendChild(clearBtn);
        }
        headRowS.appendChild(rightWrap);
        const inp = mk(doc, 'input');
        inp.type = 'password';
        inp.autocomplete = 'new-password';
        inp.placeholder = info.configured
          ? 'Paste a new value to replace it, or leave blank to keep it'
          : meta.placeholder;
        inp.setAttribute('aria-label', meta.label);
        inp.addEventListener('input', () => markDirty(true));
        secretInputs.set(meta.key, inp);
        row.append(headRowS, inp);
        tagSearchable(row, {
          tabId: 'security',
          section: 'Encrypted App Secrets',
          label: meta.label,
          hint: 'Sealed in secrets.sealed.json via AES-256-GCM with Keychain master key',
          keywords: meta.keywords,
        });
        secSecrets.appendChild(row);
      }

      const customWrap = mk(doc, 'div', 'tk-settings-custom-secret');
      const customName = mk(doc, 'input');
      customName.type = 'text';
      customName.placeholder = 'Add custom secret name (e.g. bankFeedKey)';
      customName.setAttribute('aria-label', 'Custom secret name');
      const customVal = mk(doc, 'input');
      customVal.type = 'password';
      customVal.autocomplete = 'new-password';
      customVal.placeholder = 'Secret value (sealed on save)';
      customVal.setAttribute('aria-label', 'Custom secret value');
      customName.addEventListener('input', () => markDirty(true));
      customVal.addEventListener('input', () => markDirty(true));
      customWrap.append(customName, customVal);
      tagSearchable(customWrap, {
        tabId: 'security',
        section: 'Encrypted App Secrets',
        label: 'Add Custom Secret',
        hint: 'Seal an additional named secret in secrets.sealed.json',
        keywords: 'custom secret add new sealed keychain password api key',
      });
      secSecrets.appendChild(customWrap);
      securityHost.appendChild(secSecrets);

      const pkCard = mk(doc, 'div', 'tk-settings-card');
      pkCard.appendChild(
        mk(doc, 'h3', 'tk-settings-card-title', 'Passkeys (WebAuthn · 1Password, iCloud Keychain & Hardware Keys)'),
      );
      const passkeysHost = mk(doc, 'div', 'passkeys-host');
      pkCard.appendChild(passkeysHost);
      tagSearchable(pkCard, {
        tabId: 'security',
        section: 'Passkeys',
        label: 'Passkeys (WebAuthn)',
        hint: 'Register, rename, or remove WebAuthn passkeys for sign-in',
        keywords: 'passkey webauthn login sign in 1password icloud keychain hardware key auth',
      });
      securityHost.appendChild(pkCard);
      if (window.__TK_PASSKEYS__?.mountPasskeyManager) {
        void window.__TK_PASSKEYS__.mountPasskeyManager(passkeysHost, { apiCall: hostApi, onStatus: setStatus });
      } else {
        passkeysHost.appendChild(mk(doc, 'p', 'tk-settings-hint', 'Passkey manager unavailable in this browser.'));
      }

      // Wire dirty tracking on all non-secret inputs
      for (const el of [
        fVault.inp,
        fStepIn,
        fSqlUrl?.inp,
        fOmlxUrl.inp,
        fOmlxWait.inp,
        fMailbox.inp,
        fJmapUrl.inp,
        fMarkers.inp,
        fTlsCert.inp,
        fTlsKey.inp,
      ]) {
        if (!el) continue;
        el.addEventListener('input', () => markDirty(true));
        el.addEventListener('change', () => markDirty(true));
      }

      hostFormState = {
        fVault,
        fStepIn,
        fSqlUrl,
        fOmlxUrl,
        fOmlxWait,
        fMailbox,
        fJmapUrl,
        fMarkers,
        fTlsCert,
        fTlsKey,
        secretInputs,
        pendingClears,
        customName,
        customVal,
      };
      saveBtn.hidden = false;
      isDirty = false;
      saveBtn.disabled = true;
      setFootStatus('All host settings saved. Appearance changes apply immediately.');
      if (searchInput.value.trim()) applySearch();
    }

    async function saveHostSettings() {
      if (!hostApi || !hostFormState || isSaving) return;
      const st = hostFormState;
      isSaving = true;
      saveBtn.disabled = true;
      setFootStatus('Sealing settings…');
      try {
        const nextSecrets = {};
        for (const [k, inp] of st.secretInputs.entries()) {
          const val = inp.value.trim();
          if (val) {
            nextSecrets[k] = val;
            st.pendingClears.delete(k);
          }
        }
        const cKey = st.customName.value.trim();
        const cVal = st.customVal.value.trim();
        if (cKey && cVal) nextSecrets[cKey] = cVal;
        const markers = st.fMarkers.inp.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const nextSettings = {
          vaultRoot: st.fVault.inp.value.trim(),
          omlxUrl: st.fOmlxUrl.inp.value.trim(),
          omlxStartupWaitSec:
            st.fOmlxWait.inp.value.trim() === ''
              ? 30
              : Math.max(0, Math.min(120, Math.round(Number(st.fOmlxWait.inp.value)))),
          tlsCertPath: st.fTlsCert.inp.value.trim(),
          tlsKeyPath: st.fTlsKey.inp.value.trim(),
          stepInOnDoubleClick: Boolean(st.fStepIn.checked),
          fastmailMailbox: st.fMailbox.inp.value.trim() || 'References',
          fastmailSessionUrl: st.fJmapUrl.inp.value.trim(),
          tier1Markers: markers,
        };
        if (st.fSqlUrl) nextSettings.sqlcipherUrl = st.fSqlUrl.inp.value.trim();
        const updated = await hostApi('/api/host/settings', {
          method: 'PUT',
          body: {
            settings: nextSettings,
            secrets: nextSecrets,
            clearSecrets: [...st.pendingClears],
          },
        });
        isSaving = false;
        renderHostForm(updated);
        setFootStatus('Saved App Settings and sealed secrets (secrets.sealed.json).', 'ok');
        setStatus('Saved App Settings and sealed secrets (secrets.sealed.json).');
      } catch (err) {
        isSaving = false;
        saveBtn.disabled = false;
        setFootStatus(`Save failed: ${err?.message || err}`, 'err');
      }
    }

    async function loadHostSettings() {
      if (!hostApi) {
        renderReadOnlyHostTabs();
        return;
      }
      setFootStatus('Loading host settings…');
      try {
        const snap = await hostApi('/api/host/settings', { skipAuthPrompt: true });
        renderHostForm(snap);
      } catch (err) {
        const msg = String(err?.message || err || '');
        if (/403|sign in|auth|session/i.test(msg)) {
          hostAuthNeeded = true;
          renderReadOnlyHostTabs(
            'Sign in to edit workspace paths, connector endpoints, TLS keys, secrets, and passkeys.',
          );
        } else {
          renderReadOnlyHostTabs(`Unable to load host settings: ${msg}`);
        }
      }
    }

    function open({ tab = null, opener = null } = {}) {
      lastOpener = opener || doc.activeElement || openTrigger || null;
      if (tab && tabPanels.has(tab)) selectTab(tab);
      updateOrientation();
      renderAppearance();
      renderLanguage();
      if (!dialog.open) dialog.showModal();
      void loadHostSettings();
      if (searchInput.value.trim()) applySearch();
    }

    function close() {
      if (dialog.open) dialog.close();
    }

    // Events
    closeTopBtn.onclick = close;
    closeFootBtn.onclick = close;
    saveBtn.onclick = () => {
      void saveHostSettings();
    };
    searchInput.oninput = applySearch;
    searchClearBtn.onclick = clearSearch;
    emptyClear.onclick = clearSearch;

    // Arrow-key navigation inside tablist (WAI-ARIA automatic activation)
    rail.addEventListener('keydown', (ev) => {
      const idx = TABS.findIndex((t) => t.id === activeTab);
      if (idx < 0) return;
      let nextIdx = -1;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = TABS.length - 1;
      if (nextIdx >= 0) {
        ev.preventDefault();
        selectTab(TABS[nextIdx].id, { focusTab: true });
      }
    });

    // Clear active search on first Esc; close dialog on second Esc
    dialog.addEventListener('cancel', (ev) => {
      if (searchInput.value.trim().length > 0) {
        ev.preventDefault();
        clearSearch();
      }
    });

    dialog.addEventListener('keydown', (ev) => {
      const tag = (doc.activeElement?.tagName || '').toLowerCase();
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        searchInput.focus();
        searchInput.select();
      } else if (ev.key === '/' && tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
        ev.preventDefault();
        searchInput.focus();
        searchInput.select();
      } else if (ev.key === 'Escape' && searchInput.value.trim().length > 0) {
        ev.preventDefault();
        ev.stopPropagation();
        clearSearch();
      }
    });

    dialog.addEventListener('close', () => {
      abortActiveTests();
      if (lastOpener && typeof lastOpener.focus === 'function' && lastOpener.isConnected !== false) {
        lastOpener.focus();
      }
      lastOpener = null;
    });

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', updateOrientation);
      window.addEventListener('keydown', (ev) => {
        if ((ev.metaKey || ev.ctrlKey) && ev.key === ',') {
          ev.preventDefault();
          if (dialog.open) {
            searchInput.focus();
            searchInput.select();
          } else {
            open({ opener: doc.activeElement || openTrigger });
          }
        }
      });
    }

    if (openTrigger) {
      openTrigger.onclick = (ev) => {
        ev.stopPropagation();
        open({ opener: openTrigger });
      };
    }

    // Keep Appearance tab synced if theme mode or zoom changes from header / hotkeys (⌥⇧T, ⌘+/-)
    const uiPrefs = getUiPrefs();
    let suppressPrefsSync = false;
    if (typeof uiPrefs.subscribe === 'function') {
      uiPrefs.subscribe(() => {
        if (suppressPrefsSync || !dialog.open) return;
        suppressPrefsSync = true;
        try {
          renderAppearance();
        } finally {
          suppressPrefsSync = false;
        }
      });
    }

    // Initial render for non-host tabs so test DOM assertions see complete structure immediately
    renderAppearance();
    renderLanguage();
    if (!hostApi) {
      renderReadOnlyHostTabs();
    }

    return {
      open,
      close,
      selectTab,
      applySearch,
      clearSearch,
      refreshAppearance: renderAppearance,
      refreshReadOnlyStatus: () => {
        if (!hostApi || !loadedHostSnap) renderReadOnlyHostTabs();
      },
      reloadHost: () => loadHostSettings(),
      getState: () => ({
        activeTab,
        query: searchInput.value,
        isDirty,
        hasHostForm: Boolean(hostFormState),
      }),
    };
  }

  const api = {
    TABS,
    DEFAULT_UI_PREFS,
    TYPO_PRESETS,
    SECRET_META,
    matchesSearchQuery,
    getUiPrefs,
    createSettingsDialog,
  };
  if (typeof root === 'object' && root) root.__TK_SETTINGS_DIALOG__ = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
