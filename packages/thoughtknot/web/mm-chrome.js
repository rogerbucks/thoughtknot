// Stage 1: Mission Map Chrome Controller (6-Slot Theme + 5-Knob Per-Side Typography, UI Zoom, Floating Filter Bar).
// Zero innerHTML; persists preferences in localStorage; matches Mission Map keyboard shortcuts.
(function () {
  const DEFAULTS = {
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
  };

  const TYPO_PRESETS = {
    'crisp-day': { fontSize: 13, fontWeight: 400, headWeight: 700, smallSize: 12, smallWeight: 600 },
    'anti-glare': { fontSize: 13, fontWeight: 450, headWeight: 700, smallSize: 12, smallWeight: 600 },
    compact: { fontSize: 12, fontWeight: 400, headWeight: 700, smallSize: 11, smallWeight: 600 },
    'large-read': { fontSize: 15, fontWeight: 400, headWeight: 700, smallSize: 13, smallWeight: 600 },
  };

  const prefs = Object.assign({}, DEFAULTS);
  try {
    const saved = JSON.parse(window.localStorage.getItem('tk-studio:ui-prefs') || '{}');
    if (saved && typeof saved === 'object') Object.assign(prefs, saved);
  } catch (_) {}

  function savePrefs() {
    try {
      window.localStorage.setItem('tk-studio:ui-prefs', JSON.stringify(prefs));
    } catch (_) {}
  }

  function activeSide() {
    if (prefs.themeMode === 'dark') return 'dark';
    if (prefs.themeMode === 'light') return 'light';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyPrefs() {
    const root = document.documentElement;
    root.setAttribute('data-light-theme', prefs.lightTheme);
    root.setAttribute('data-dark-theme', prefs.darkTheme);
    if (prefs.themeMode === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', prefs.themeMode);

    const s = root.style;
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
    s.setProperty('--mm-ui-zoom', String(z));
    s.setProperty('--mm-ui-zoom-inv', String(Math.round((1 / z) * 1000) / 1000));

    const zLbl = document.getElementById('zoomResetBtn');
    if (zLbl) zLbl.textContent = Math.round(z * 100) + '%';
    savePrefs();
  }

  function mk(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function renderThemePopover() {
    const panel = document.getElementById('settingsDisplaySection') || document.getElementById('themeMenuPanel');
    if (!panel) return;
    panel.textContent = '';
    const side = activeSide();
    const cap = side === 'dark' ? 'dark' : 'light';

    // 1. Mode (Auto / Light / Dark)
    const secMode = mk('div', 'tp-section');
    secMode.appendChild(mk('div', 'tp-title', 'Appearance Mode (⌥⇧T)'));
    const modeRow = mk('div', 'tp-btn-grid');
    for (const [m, lbl] of [
      ['auto', 'Auto'],
      ['light', 'Light'],
      ['dark', 'Dark'],
    ]) {
      const b = mk('button', 'tp-chip' + (prefs.themeMode === m ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        prefs.themeMode = m;
        applyPrefs();
        renderThemePopover();
      };
      modeRow.appendChild(b);
    }
    secMode.appendChild(modeRow);
    panel.appendChild(secMode);

    // 2. Quick Pairs
    const secPairs = mk('div', 'tp-section');
    secPairs.appendChild(mk('div', 'tp-title', 'Quick Theme Pairs'));
    const pairRow = mk('div', 'tp-btn-grid');
    for (const [lbl, l, d] of [
      ['Blue Cockpit', 'blue-white', 'midnight-slate'],
      ['Reading', 'soft-paper', 'near-black'],
      ['Warm Focus', 'warm-linen', 'deep-forest'],
    ]) {
      const b = mk('button', 'tp-chip' + (prefs.lightTheme === l && prefs.darkTheme === d ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        prefs.lightTheme = l;
        prefs.darkTheme = d;
        applyPrefs();
        renderThemePopover();
      };
      pairRow.appendChild(b);
    }
    secPairs.appendChild(pairRow);
    panel.appendChild(secPairs);

    // 3. Light & Dark Slot Pickers
    const secSlots = mk('div', 'tp-section');
    secSlots.appendChild(mk('div', 'tp-title', 'Light Slot · Dark Slot'));
    const lRow = mk('div', 'tp-btn-grid');
    for (const [id, lbl] of [
      ['blue-white', 'Blue & White'],
      ['soft-paper', 'Soft Paper'],
      ['warm-linen', 'Warm Linen'],
    ]) {
      const b = mk('button', 'tp-chip' + (prefs.lightTheme === id ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        prefs.lightTheme = id;
        applyPrefs();
        renderThemePopover();
      };
      lRow.appendChild(b);
    }
    const dRow = mk('div', 'tp-btn-grid');
    for (const [id, lbl] of [
      ['midnight-slate', 'Midnight Slate'],
      ['near-black', 'Near Black'],
      ['deep-forest', 'Deep Forest'],
    ]) {
      const b = mk('button', 'tp-chip' + (prefs.darkTheme === id ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        prefs.darkTheme = id;
        applyPrefs();
        renderThemePopover();
      };
      dRow.appendChild(b);
    }
    secSlots.appendChild(lRow);
    secSlots.appendChild(dRow);
    panel.appendChild(secSlots);

    // 4. Typography Presets + 5 Knobs for active side (ArbuxSans / ArbuxMono)
    const secTypo = mk('div', 'tp-section');
    secTypo.appendChild(mk('div', 'tp-title', 'Arbux Typography (' + side.toUpperCase() + ' side)'));
    const preRow = mk('div', 'tp-btn-grid');
    for (const [pid, cfg] of Object.entries(TYPO_PRESETS)) {
      const b = mk('button', 'tp-chip', pid.replace('-', ' '));
      b.type = 'button';
      b.onclick = () => {
        prefs[cap + 'FontSize'] = cfg.fontSize;
        prefs[cap + 'FontWeight'] = cfg.fontWeight;
        prefs[cap + 'HeadWeight'] = cfg.headWeight;
        prefs[cap + 'SmallSize'] = cfg.smallSize;
        prefs[cap + 'SmallWeight'] = cfg.smallWeight;
        applyPrefs();
        renderThemePopover();
      };
      preRow.appendChild(b);
    }
    secTypo.appendChild(preRow);

    const knobs = [
      ['Body Size', cap + 'FontSize', [12, 13, 14, 15], 'px'],
      ['Body Weight', cap + 'FontWeight', [350, 400, 450, 500], ''],
      ['Heading Weight', cap + 'HeadWeight', [500, 600, 700, 800], ''],
      ['Small Size', cap + 'SmallSize', [10, 11, 12, 13], 'px'],
      ['Small Weight', cap + 'SmallWeight', [400, 500, 600, 700], ''],
    ];
    for (const [lbl, key, vals, unit] of knobs) {
      const r = mk('div', 'tp-row');
      r.appendChild(mk('span', '', lbl));
      const g = mk('div', 'tp-btn-grid');
      for (const v of vals) {
        const b = mk('button', 'tp-chip' + (prefs[key] === v ? ' active' : ''), v + unit);
        b.type = 'button';
        b.onclick = () => {
          prefs[key] = v;
          applyPrefs();
          renderThemePopover();
        };
        g.appendChild(b);
      }
      r.appendChild(g);
      secTypo.appendChild(r);
    }
    const resetBtn = mk('button', 'tp-chip', '↺ Reset Defaults');
    resetBtn.type = 'button';
    resetBtn.onclick = () => {
      Object.assign(prefs, DEFAULTS);
      applyPrefs();
      renderThemePopover();
    };
    secTypo.appendChild(resetBtn);
    panel.appendChild(secTypo);
  }

  // Floating Filter Bar (highlights matches in #lensStage and steps with Enter / Shift+Enter)
  let hits = [];
  let hitIdx = -1;

  function clearHighlights() {
    document.querySelectorAll('mark.mm-search-hit').forEach((m) => {
      const parent = m.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(m.textContent || ''), m);
        parent.normalize();
      }
    });
    hits = [];
    hitIdx = -1;
    const cnt = document.getElementById('filterCount');
    if (cnt) cnt.textContent = '';
  }

  function runSearch(query) {
    clearHighlights();
    const q = String(query || '').trim();
    if (!q) return;
    const root = document.getElementById('lensStage');
    if (!root) return;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) {
      if (n.nodeValue && re.test(n.nodeValue)) {
        re.lastIndex = 0;
        nodes.push(n);
      }
    }
    for (const tn of nodes) {
      const text = tn.nodeValue;
      const frag = document.createDocumentFragment();
      let last = 0;
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(text)) !== null) {
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const mark = mk('mark', 'mm-search-hit', m[0]);
        hits.push(mark);
        frag.appendChild(mark);
        last = m.index + m[0].length;
      }
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
    }
    stepHit(1);
  }

  function stepHit(delta) {
    const cnt = document.getElementById('filterCount');
    if (hits.length === 0) {
      if (cnt) cnt.textContent = '0';
      return;
    }
    if (hitIdx >= 0 && hits[hitIdx]) hits[hitIdx].classList.remove('is-active');
    hitIdx = (hitIdx + delta + hits.length) % hits.length;
    hits[hitIdx].classList.add('is-active');
    hits[hitIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (cnt) cnt.textContent = hitIdx + 1 + '/' + hits.length;
  }

  function wireChrome() {
    applyPrefs();
    const btnTheme = document.getElementById('themeMenuBtn');
    const panel = document.getElementById('themeMenuPanel');
    if (btnTheme && panel) {
      btnTheme.onclick = (ev) => {
        ev.stopPropagation();
        panel.hidden = !panel.hidden;
        if (!panel.hidden) renderThemePopover();
      };
      document.addEventListener('click', (ev) => {
        if (!panel.hidden && !panel.contains(ev.target) && !btnTheme.contains(ev.target)) panel.hidden = true;
      });
    }

    const zOut = document.getElementById('zoomOutBtn');
    const zIn = document.getElementById('zoomInBtn');
    const zReset = document.getElementById('zoomResetBtn');
    if (zOut)
      zOut.onclick = () => {
        prefs.uiZoom = Math.max(0.5, prefs.uiZoom - 0.1);
        applyPrefs();
      };
    if (zIn)
      zIn.onclick = () => {
        prefs.uiZoom = Math.min(1.5, prefs.uiZoom + 0.1);
        applyPrefs();
      };
    if (zReset)
      zReset.onclick = () => {
        prefs.uiZoom = 1;
        applyPrefs();
      };

    const bar = document.getElementById('floatingFilterBar');
    const trig = document.getElementById('filterTriggerBtn');
    const inp = document.getElementById('filterInput');
    const prev = document.getElementById('filterPrevBtn');
    const next = document.getElementById('filterNextBtn');
    const cls = document.getElementById('filterCloseBtn');
    if (bar && trig && inp) {
      const openBar = () => {
        bar.classList.remove('is-collapsed');
        inp.focus();
        inp.select();
      };
      const closeBar = () => {
        clearHighlights();
        inp.value = '';
        bar.classList.add('is-collapsed');
      };
      trig.onclick = openBar;
      if (cls) cls.onclick = closeBar;
      if (prev) prev.onclick = () => stepHit(-1);
      if (next) next.onclick = () => stepHit(1);
      inp.oninput = () => runSearch(inp.value);
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          stepHit(ev.shiftKey ? -1 : 1);
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          closeBar();
        }
      };

      window.addEventListener('keydown', (ev) => {
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'f') {
          ev.preventDefault();
          openBar();
        } else if ((ev.metaKey || ev.ctrlKey) && (ev.key === '+' || ev.key === '=')) {
          ev.preventDefault();
          prefs.uiZoom = Math.min(1.5, prefs.uiZoom + 0.1);
          applyPrefs();
        } else if ((ev.metaKey || ev.ctrlKey) && ev.key === '-') {
          ev.preventDefault();
          prefs.uiZoom = Math.max(0.5, prefs.uiZoom - 0.1);
          applyPrefs();
        } else if ((ev.metaKey || ev.ctrlKey) && ev.key === '0') {
          ev.preventDefault();
          prefs.uiZoom = 1;
          applyPrefs();
        } else if (ev.altKey && ev.shiftKey && ev.key.toLowerCase() === 't') {
          ev.preventDefault();
          const order = ['auto', 'light', 'dark'];
          prefs.themeMode = order[(order.indexOf(prefs.themeMode) + 1) % 3];
          applyPrefs();
        } else if (ev.key === 'Escape') {
          if (document.querySelector('dialog[open]')) return;
          if (panel && !panel.hidden) panel.hidden = true;
          else if (!bar.classList.contains('is-collapsed')) closeBar();
        }
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireChrome);
  else wireChrome();
})();
