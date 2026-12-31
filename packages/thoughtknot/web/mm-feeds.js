// Security list UI: search the downloaded public lists (every CVE, and CISA known exploited) and save one entry as a
// Reference. The list lives in its own file, so nothing here loads until this view is open (#3342).
(function () {
  const say = window.__TK_WORDS__.wordsFor('feeds', {
    working: '{list}: {progress}…',
    noProgress: 'working',
    count: '{list}: {total}',
    failed: '{list}: {total}. The last update failed: {why}',
    noReason: 'no reason given',
    updated: '{list}: {total}. Updated {when}',
    cves: { one: '{count} CVE. Updated {when}', other: '{count} CVEs. Updated {when}' },
    cvesFlagged: {
      one: '{count} CVE, {flagged} known exploited. Updated {when}',
      other: '{count} CVEs, {flagged} known exploited. Updated {when}',
    },
    critical: 'Critical',
    high: 'High',
    medium: 'Medium',
    low: 'Low',
    changeHistoryCould: 'The change history could not be read: {why}',
    nowYourReferences: '{id} is now in your References, marked "not checked".',
    couldNotSave: 'Could not save it: {why}',
    noDescriptionPublished: 'No description was published.',
    changed: '{date}: changed {what}',
    yourReferences: '✓ In your References',
    open: 'Open it',
    saveReferences: 'Save to References',
    officialPage: 'Official page ↗',
    withdrawn: 'Withdrawn',
    knownExploited: 'Known exploited',
    saved: '✓ Saved',
    listCouldNot: 'The list could not be read: {why}',
    tryAgain: 'Try again',
    searching: 'Searching…',
    nothingMatchesTry: 'Nothing matches. Try fewer words.',
    loading: 'Loading…',
    showMore: 'Show more',
    update: '↻ Update',
    searchProductVendor: 'Search by product, vendor or CVE number',
    searchSecurityList: 'Search the security list',
    severity: 'Severity',
    anySeverity: 'Any severity',
    highCritical: 'High and critical',
    criticalOnly: 'Critical only',
    published: 'Published',
    anyDate: 'Any date',
    lastWeek: 'Last 7 days',
    lastMonth: 'Last 30 days',
    lastYear: 'Last 12 months',
    downloadingSecurityList: 'Downloading the security list',
    everyPublishedCve: 'Every published CVE, ready to search',
    takesFewMinutes: 'This takes a few minutes. You can keep working, or close this page.',
    downloadAboutMb:
      'The download is about 790 MB and needs about 1.4 GB of free space, then 500 MB once it is done. It updates daily while ThoughtKnot is running. It is not in your backups, because it can be downloaded again. Anything you save to References is.',
    downloadList: 'Download the list',
    didNotWork: 'That did not work: {why}',
    securityList: 'Security list',
  });

  const PAGE = 50;
  const POLL_MS = 3000;
  const DAY_MS = 86_400_000;

  const freshState = () => ({
    query: '',
    exploitedOnly: false,
    minScore: '',
    days: '',
    lists: null,
    records: [],
    hasMore: false,
    openId: null,
    detail: null,
    loading: false,
    error: '',
    seq: 0,
  });
  let view = freshState();

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const button = (cls, text, onclick) => {
    const b = mk('button', cls, text);
    b.type = 'button';
    b.onclick = onclick;
    return b;
  };
  const messageOf = (err) => err?.message || String(err);
  const isBusy = (l) => l.status === 'queued' || l.status === 'running';
  const cveList = () => (view.lists || []).find((l) => l.source === 'cve');

  function severity(score) {
    if (typeof score !== 'number') return null;
    if (score >= 9) return { word: say('critical'), tone: 'risk' };
    if (score >= 7) return { word: say('high'), tone: 'warn' };
    if (score >= 4) return { word: say('medium'), tone: '' };
    return { word: say('low'), tone: '' };
  }

  const whenUpdated = (list) => window.__TK_REGION__.region().moment(list.last_ok_at);

  function listStatusText(list) {
    if (list.status === 'queued' || list.status === 'running') {
      return say('working', { list: list.label, progress: list.progress || say('noProgress') });
    }
    const about = { list: list.label, total: Number(list.count || 0) };
    if (list.status === 'error') return say('failed', { ...about, why: list.error || say('noReason') });
    return list.last_ok_at ? say('updated', { ...about, when: whenUpdated(list) }) : say('count', about);
  }

  function searchArgs(offset) {
    const args = { source: 'cve', limit: PAGE, offset };
    if (view.query.trim()) args.query = view.query.trim();
    if (view.exploitedOnly) args.exploitedOnly = true;
    if (view.minScore) args.minScore = Number(view.minScore);
    if (view.days) args.since = new Date(Date.now() - Number(view.days) * DAY_MS).toISOString().slice(0, 10);
    return args;
  }

  /** One mounted copy of the view. The app rebuilds its page often, so old copies stop when they leave the page. */
  function mount(root, ctx) {
    const status = mk('div', 'tk-list-status');
    status.setAttribute('role', 'status');
    const body = mk('div');
    const results = mk('div', 'tk-list-results');
    let shown = '';
    let typing = null;
    let poll = null;
    const gone = () => root.isConnected === false;

    async function load({ more = false } = {}) {
      const seq = (view.seq += 1);
      view.loading = true;
      drawResults();
      try {
        const res = await ctx.callTool('thoughtknot_search_lists', searchArgs(more ? view.records.length : 0));
        if (seq !== view.seq) return;
        const found = res?.structuredContent || {};
        const known = new Set(more ? view.records.map((r) => r.record_id) : []);
        view.records = [...(more ? view.records : []), ...(found.records || []).filter((r) => !known.has(r.record_id))];
        view.hasMore = Boolean(found.hasMore);
        view.lists = found.lists || [];
        view.error = '';
      } catch (err) {
        if (seq !== view.seq) return;
        view.error = messageOf(err);
      }
      view.loading = false;
      if (!gone()) draw();
    }

    function watchProgress() {
      clearTimeout(poll);
      if (!(view.lists || []).some(isBusy)) return;
      poll = setTimeout(async () => {
        if (gone()) return;
        const wasBusy = isBusy(cveList() || {});
        try {
          const res = await ctx.callTool('thoughtknot_search_lists', { source: 'cve', limit: 1 });
          view.lists = res?.structuredContent?.lists || view.lists;
        } catch {
          // The next check tries again.
        }
        if (gone()) return;
        if (wasBusy && !isBusy(cveList() || {})) load();
        else {
          drawStatus();
          watchProgress();
        }
      }, POLL_MS);
      poll?.unref?.();
    }

    async function startDownload(btn) {
      btn.disabled = true;
      try {
        const res = await ctx.callTool('thoughtknot_list_action', { action: 'refresh' });
        view.lists = res?.structuredContent?.lists || view.lists;
        view.error = '';
      } catch (err) {
        view.error = messageOf(err);
      }
      if (!gone()) draw();
    }

    async function toggle(rec) {
      if (view.openId === rec.record_id) {
        view.openId = null;
        drawResults();
        return;
      }
      view.openId = rec.record_id;
      view.detail = null;
      drawResults();
      try {
        const res = await ctx.callTool('thoughtknot_search_lists', { source: 'cve', recordId: rec.record_id });
        if (view.openId !== rec.record_id) return;
        view.detail = res?.structuredContent?.record || null;
      } catch (err) {
        ctx.setStatus(say('changeHistoryCould', { why: messageOf(err) }));
      }
      if (!gone()) drawResults();
    }

    async function save(rec, btn) {
      btn.disabled = true;
      try {
        const res = await ctx.callTool('thoughtknot_list_action', {
          action: 'save',
          source: 'cve',
          recordId: rec.record_id,
          topic: ctx.activeTopic || undefined,
        });
        rec.reference_id = res?.structuredContent?.reference_id || null;
        ctx.setStatus(say('nowYourReferences', { id: rec.record_id }));
        await ctx.onSnapshot();
      } catch (err) {
        ctx.setStatus(say('couldNotSave', { why: messageOf(err) }));
      }
      if (!gone()) drawResults();
    }

    function drawDetail(rec) {
      const full = view.detail?.record_id === rec.record_id ? view.detail : rec;
      const box = mk('div', 'tk-list-detail');
      box.appendChild(mk('p', '', full.summary || say('noDescriptionPublished')));
      const changes = Array.isArray(full.history) ? full.history : [];
      if (changes.length > 0) {
        const list = mk('ul', 'mm-sub');
        for (const c of changes.slice(0, 5)) {
          const what = Object.keys(c.before || {}).join(', ') || 'details';
          list.appendChild(mk('li', '', say('changed', { date: String(c.changed_at || '').slice(0, 10), what })));
        }
        box.appendChild(list);
      }
      const row = mk('div', 'mm-icon-group');
      if (rec.reference_id) {
        row.appendChild(mk('span', 'mm-badge ok', say('yourReferences')));
        const saved = (ctx.sources || []).find((s) => s.id === rec.reference_id);
        if (saved) row.appendChild(button('mm-icon-btn', say('open'), () => ctx.onSelect('sources', saved)));
      } else {
        const btn = button('mm-icon-btn active', say('saveReferences'), () => save(rec, btn));
        row.appendChild(btn);
      }
      if (/^https:\/\//.test(full.url || '')) {
        const a = mk('a', 'mm-icon-btn', say('officialPage'));
        a.href = full.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        row.appendChild(a);
      }
      box.appendChild(row);
      return box;
    }

    function drawRow(rec) {
      const item = mk('li', 'tk-list-row');
      const open = view.openId === rec.record_id;
      const head = button('tk-list-head', '', () => toggle(rec));
      head.setAttribute('aria-expanded', String(open));
      const top = mk('span', 'tk-list-line');
      top.appendChild(mk('strong', '', rec.record_id));
      const sev = severity(rec.score);
      if (sev) top.appendChild(mk('span', `mm-badge ${sev.tone}`, `${rec.score} ${sev.word}`));
      if (rec.removed_at) top.appendChild(mk('span', 'mm-badge', say('withdrawn')));
      if (rec.flagged) top.appendChild(mk('span', 'mm-badge risk', say('knownExploited')));
      if (rec.reference_id) top.appendChild(mk('span', 'mm-badge ok', say('saved')));
      top.appendChild(mk('span', 'mm-sub', rec.published));
      head.appendChild(top);
      head.appendChild(mk('span', 'tk-list-title', rec.title || rec.summary));
      const maker = [rec.vendor, rec.product].filter(Boolean).join(' · ');
      if (maker) head.appendChild(mk('span', 'mm-sub tk-list-title', maker));
      item.appendChild(head);
      if (open) item.appendChild(drawDetail(rec));
      return item;
    }

    function drawResults() {
      results.replaceChildren();
      results.setAttribute('aria-busy', String(view.loading));
      if (view.error) {
        results.appendChild(mk('p', 'mm-sub', say('listCouldNot', { why: view.error })));
        results.appendChild(button('mm-icon-btn', say('tryAgain'), () => load()));
        return;
      }
      if (view.records.length === 0) {
        results.appendChild(mk('p', 'mm-sub', view.loading ? say('searching') : say('nothingMatchesTry')));
        return;
      }
      const list = mk('ul', 'tk-list-rows');
      for (const rec of view.records) list.appendChild(drawRow(rec));
      results.appendChild(list);
      if (view.hasMore) {
        const btn = button('mm-icon-btn', view.loading ? say('loading') : say('showMore'), () => load({ more: true }));
        btn.disabled = view.loading;
        results.appendChild(btn);
      }
    }

    function drawStatus() {
      status.replaceChildren();
      const lists = view.lists || [];
      const cve = cveList();
      const flagged = lists.find((l) => l.source === 'cisa-kev');
      if (cve && lists.every((l) => l.status === 'ok')) {
        const about = { count: cve.count, flagged: flagged?.count, when: whenUpdated(cve) };
        status.appendChild(mk('span', 'mm-sub', say(flagged ? 'cvesFlagged' : 'cves', about)));
      } else for (const l of lists) status.appendChild(mk('span', 'mm-sub', listStatusText(l)));
      if ((cveList()?.count || 0) === 0 || (view.lists || []).some(isBusy)) return;
      const btn = button('mm-icon-btn', say('update'), () => startDownload(btn));
      status.appendChild(btn);
    }

    function filterSelect(label, key, options) {
      const sel = mk('select');
      sel.setAttribute('aria-label', label);
      for (const [value, text] of options) {
        const o = mk('option', '', text);
        o.value = value;
        o.selected = view[key] === value;
        sel.appendChild(o);
      }
      sel.onchange = () => {
        view[key] = sel.value;
        load();
      };
      return sel;
    }

    function drawFilters() {
      const bar = mk('div', 'mm-icon-group tk-list-filters');
      const q = mk('input');
      q.type = 'search';
      q.dataset.tkSearchId = 'security-list-search';
      q.placeholder = say('searchProductVendor');
      q.setAttribute('aria-label', say('searchSecurityList'));
      q.value = view.query;
      q.oninput = () => {
        view.query = q.value;
        clearTimeout(typing);
        typing = setTimeout(() => load(), 250);
      };
      bar.appendChild(q);
      const flag = button(`mm-icon-btn${view.exploitedOnly ? ' active' : ''}`, say('knownExploited'), () => {
        view.exploitedOnly = !view.exploitedOnly;
        flag.className = `mm-icon-btn${view.exploitedOnly ? ' active' : ''}`;
        flag.setAttribute('aria-pressed', String(view.exploitedOnly));
        load();
      });
      flag.setAttribute('aria-pressed', String(view.exploitedOnly));
      bar.appendChild(flag);
      bar.appendChild(
        filterSelect(say('severity'), 'minScore', [
          ['', say('anySeverity')],
          ['7', say('highCritical')],
          ['9', say('criticalOnly')],
        ]),
      );
      bar.appendChild(
        filterSelect(say('published'), 'days', [
          ['', say('anyDate')],
          ['7', say('lastWeek')],
          ['30', say('lastMonth')],
          ['365', say('lastYear')],
        ]),
      );
      return bar;
    }

    function drawEmpty() {
      const box = mk('div', 'tk-list-empty');
      const busy = (view.lists || []).some(isBusy);
      box.appendChild(mk('h2', '', busy ? say('downloadingSecurityList') : say('everyPublishedCve')));
      box.appendChild(mk('p', 'mm-sub', busy ? say('takesFewMinutes') : say('downloadAboutMb')));
      if (!busy) {
        const btn = button('mm-icon-btn active', say('downloadList'), () => startDownload(btn));
        box.appendChild(btn);
      }
      if (view.error) box.appendChild(mk('p', 'mm-sub', say('didNotWork', { why: view.error })));
      return box;
    }

    function draw() {
      const cve = cveList();
      const empty = cve && (cve.count === 0 || (isBusy(cve) && !cve.last_ok_at));
      const kind = !view.lists ? 'loading' : empty ? 'empty' : 'list';
      drawStatus();
      drawResults();
      // The search box stays in place between searches, so typing is never cut off.
      if (kind !== shown || kind === 'empty') {
        const parts = { loading: () => [results], empty: () => [drawEmpty(), status] };
        body.replaceChildren(...(parts[kind] || (() => [drawFilters(), status, results]))());
      }
      shown = kind;
      status.hidden = kind === 'empty' && !view.lists.some((l) => isBusy(l) || l.status === 'error');
      watchProgress();
    }

    const card = mk('section', 'mm-card tk-list-card');
    card.setAttribute('aria-label', say('securityList'));
    card.appendChild(body);
    root.appendChild(card);
    draw();
    // A page rebuild keeps what is on screen. Only the first showing, or an unfinished search, needs a fetch.
    if (!view.lists || view.loading) load();
  }

  window.__TK_FEEDS__ = {
    renderSecurityList: mount,
    reset: () => {
      view = freshState();
    },
  };
})();
