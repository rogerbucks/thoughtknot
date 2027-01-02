// Stage 1: Mission Map Chrome Controller (6-Slot Theme + 5-Knob Per-Side Typography, UI Zoom, Floating Filter Bar).
// Zero innerHTML; persists preferences in localStorage, or in the vault where a window has none (web/kept-look.js); matches Mission Map keyboard shortcuts.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmChrome', {
    enterValue: 'Enter value',
    cancel: 'Cancel',
    pleaseEnterValue: 'Please enter a value.',
    confirmAction: 'Confirm action',
    confirm: 'Confirm',
  });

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
  const listeners = new Set();
  try {
    const saved = JSON.parse(window.localStorage.getItem('tk-studio:ui-prefs') || '{}');
    if (saved && typeof saved === 'object') Object.assign(prefs, saved);
  } catch (_) {}

  function notifyListeners() {
    const snap = Object.assign({}, prefs);
    for (const fn of listeners) fn(snap);
  }

  // web/ui-access.js keeps them, and says where.
  const keeper = window.__TK_ACCESS__?.keeper(prefs, () => applyPrefs());
  const savePrefs = () => keeper?.save();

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
    window.__TK_ACCESS__?.apply(prefs);
    s.setProperty('--mm-ui-zoom', String(z));
    s.setProperty('--mm-ui-zoom-inv', String(Math.round((1 / z) * 1000) / 1000));

    const zLbl = document.getElementById('zoomResetBtn');
    if (zLbl) zLbl.textContent = Math.round(z * 100) + '%';
    savePrefs();
    notifyListeners();
  }

  // These have their base look in web/ui-access.js.
  const BASE_LOOK = { textSize: undefined, corners: undefined, letters: undefined, signs: undefined };

  window.__TK_UI_PREFS__ = {
    getPrefs: () => Object.assign({}, prefs),
    ...keeper?.parts,
    activeSide,
    setPref: (key, value) => {
      prefs[key] = value;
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
      Object.assign(prefs, DEFAULTS, BASE_LOOK);
      applyPrefs();
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    applyPrefs,
  };

  function mk(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  let promptSeq = 0;

  window.__TK_PROMPT__ = function openPromptDialog(opts) {
    const cfg = typeof opts === 'string' ? { title: opts } : opts || {};
    const titleText = String(cfg.title || say('enterValue'));
    const prevActive = document.activeElement;
    return new Promise((resolve) => {
      const dlg = mk('dialog', 'tk-modal-dialog tk-prompt-dialog');
      const titleId = 'tk-prompt-title-' + ++promptSeq;
      dlg.setAttribute('aria-labelledby', titleId);

      const heading = mk('h1', 'tk-dialog-title', titleText);
      heading.id = titleId;
      dlg.appendChild(heading);

      if (cfg.message) dlg.appendChild(mk('p', 'tk-prompt-msg', cfg.message));

      const form = mk('form', 'tk-prompt-form');
      form.method = 'dialog';
      form.noValidate = true;

      const input = mk('input', 'tk-prompt-input');
      input.type = 'text';
      input.value = cfg.defaultValue !== undefined && cfg.defaultValue !== null ? String(cfg.defaultValue) : '';
      if (cfg.placeholder) input.placeholder = String(cfg.placeholder);
      input.setAttribute('aria-label', cfg.ariaLabel || titleText);
      input.autofocus = true;
      form.appendChild(input);

      const errEl = mk('p', 'tk-prompt-error');
      errEl.id = titleId + '-err';
      errEl.setAttribute('role', 'alert');
      errEl.hidden = true;
      form.appendChild(errEl);

      const actions = mk('div', 'tk-prompt-actions');
      const cancelBtn = mk('button', 'mm-icon-btn', cfg.cancelLabel || say('cancel'));
      cancelBtn.type = 'button';
      const okBtn = mk('button', 'mm-icon-btn active', cfg.confirmLabel || 'OK');
      okBtn.type = 'submit';
      actions.appendChild(cancelBtn);
      actions.appendChild(okBtn);
      form.appendChild(actions);
      dlg.appendChild(form);

      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        dlg.returnValue = '';
        if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
        if (prevActive && prevActive.isConnected && typeof prevActive.focus === 'function') {
          try {
            prevActive.focus();
          } catch (_) {}
        }
        resolve(value);
      };

      const submitValue = () => {
        const val = input.value;
        const trimmed = val.trim();
        let err = '';
        if (cfg.required && !trimmed) err = cfg.requiredMessage || say('pleaseEnterValue');
        else if (typeof cfg.validate === 'function') err = cfg.validate(val) || '';
        if (err) {
          errEl.textContent = String(err);
          errEl.hidden = false;
          input.setAttribute('aria-describedby', errEl.id);
          input.focus();
          return;
        }
        errEl.hidden = true;
        input.removeAttribute('aria-describedby');
        dlg.close('ok');
        finish(val);
      };

      cancelBtn.onclick = () => {
        dlg.close('cancel');
        finish(null);
      };
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        submitValue();
      });
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.isComposing) {
          ev.preventDefault();
          submitValue();
        }
      });
      dlg.addEventListener('close', () => {
        finish(dlg.returnValue === 'ok' ? input.value : null);
      });

      document.body.appendChild(dlg);
      dlg.showModal();
      input.focus();
      input.select();
    });
  };

  window.__TK_CONFIRM__ = function openConfirmDialog(opts) {
    const cfg = typeof opts === 'string' ? { message: opts } : opts || {};
    const titleText = String(cfg.title || say('confirmAction'));
    const prevActive = document.activeElement;
    return new Promise((resolve) => {
      const dlg = mk('dialog', 'tk-modal-dialog tk-prompt-dialog');
      const titleId = 'tk-confirm-title-' + ++promptSeq;
      dlg.setAttribute('aria-labelledby', titleId);

      const heading = mk('h1', 'tk-dialog-title', titleText);
      heading.id = titleId;
      dlg.appendChild(heading);
      if (cfg.message) dlg.appendChild(mk('p', 'tk-prompt-msg', cfg.message));

      const actions = mk('div', 'tk-prompt-actions');
      const cancelBtn = mk('button', 'mm-icon-btn', cfg.cancelLabel || say('cancel'));
      cancelBtn.type = 'button';
      const okBtn = mk(
        'button',
        cfg.danger ? 'mm-icon-btn danger' : 'mm-icon-btn active',
        cfg.confirmLabel || say('confirm'),
      );
      okBtn.type = 'button';
      actions.append(cancelBtn, okBtn);
      dlg.appendChild(actions);

      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        dlg.returnValue = '';
        if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
        if (prevActive && prevActive.isConnected && typeof prevActive.focus === 'function') {
          try {
            prevActive.focus();
          } catch (_) {}
        }
        resolve(Boolean(ok));
      };
      cancelBtn.onclick = () => {
        dlg.close('cancel');
        finish(false);
      };
      okBtn.onclick = () => {
        dlg.close('ok');
        finish(true);
      };
      dlg.addEventListener('close', () => finish(dlg.returnValue === 'ok'));
      document.body.appendChild(dlg);
      dlg.showModal();
      cancelBtn.focus();
    });
  };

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

  function runSearch(query, opts) {
    const scroll = !opts || opts.scroll !== false;
    clearHighlights();
    const q = String(query || '').trim();
    if (!q) return;
    const root = document.getElementById('lensStage');
    if (!root) return;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const SKIP_TAGS = new Set(['OPTION', 'TEXTAREA', 'INPUT', 'SCRIPT', 'STYLE']);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const tag = node.parentNode && node.parentNode.tagName ? String(node.parentNode.tagName).toUpperCase() : '';
        if (SKIP_TAGS.has(tag)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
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
    stepHit(1, { scroll });
  }

  function stepHit(delta, opts) {
    const scroll = !opts || opts.scroll !== false;
    const cnt = document.getElementById('filterCount');
    if (hits.length === 0) {
      if (cnt) cnt.textContent = '0';
      return;
    }
    if (hitIdx >= 0 && hits[hitIdx]) hits[hitIdx].classList.remove('is-active');
    hitIdx = (hitIdx + delta + hits.length) % hits.length;
    hits[hitIdx].classList.add('is-active');
    if (scroll) hits[hitIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (cnt) cnt.textContent = hitIdx + 1 + '/' + hits.length;
  }

  window.__TK_REFRESH_FILTER__ = () => {
    const fi = document.getElementById('filterInput');
    if (fi && fi.value && fi.value.trim()) runSearch(fi.value, { scroll: false });
  };

  function wireChrome() {
    applyPrefs();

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
      window.__TK_FIND_HERE__ = openBar;
      const openPalette = () => window.__TK_STAGE2_MODULES__?.['./app-palette.js']?.openPalette();
      trig.onclick = () => openPalette() || openBar();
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
        const dialogOpen = Boolean(document.querySelector('dialog[open]'));
        if (ev.key === 'Escape') {
          if (dialogOpen) return;
          if (!bar.classList.contains('is-collapsed')) closeBar();
          return;
        }
        if (dialogOpen) return;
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
        }
      });
    }
  }

  function makeActivatable(el, label, onActivate) {
    if (!el || typeof el.setAttribute !== 'function') return el;
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    if (label) el.setAttribute('aria-label', String(label));
    if (typeof onActivate === 'function' && typeof el.addEventListener === 'function') {
      const skipNested = (ev) => {
        const t = ev && ev.target;
        return Boolean(
          t && t !== el && typeof t.closest === 'function' && t.closest('button, a, input, select, textarea'),
        );
      };
      let spaceDown = false;
      el.addEventListener('click', (ev) => {
        if (skipNested(ev)) return;
        onActivate(ev);
      });
      el.addEventListener('keydown', (ev) => {
        if (skipNested(ev)) return;
        if (ev.key === 'Enter') {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          onActivate(ev);
        } else if (ev.key === ' ') {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          spaceDown = true;
        }
      });
      el.addEventListener('keyup', (ev) => {
        if (ev.key === ' ') {
          const shouldFire = spaceDown && !skipNested(ev);
          spaceDown = false;
          if (shouldFire) onActivate(ev);
        }
      });
      el.addEventListener('blur', () => {
        spaceDown = false;
      });
    }
    return el;
  }

  window.__TK_A11Y__ = { makeActivatable };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireChrome);
  else wireChrome();
})();
