// ThoughtKnot Watchers & Scheduled Analysis UI (Flow 1D + 2A).
// Zero innerHTML; plain-language cards, 1-click cyber/feed templates, Run Now, and direct links to sources/ & artefacts.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmWatchers', {
    cisaKev: 'CISA KEV (JSON)',
    cveKevDelta: 'CVE + KEV Immediate Stream',
    eGCyber: 'e.g. Cyber Alerts (CISA KEV)',
    rssFeedHttps: 'RSS Feed (HTTPS)',
    atomFeedHttps: 'Atom Feed (HTTPS)',
    jsonFeedHttps: 'JSON Feed (HTTPS)',
    fastmailMailboxJmap: 'Fastmail Mailbox (JMAP)',
    securityFastmailOnly: 'Security (Fastmail only)',
    every15Minutes: 'Every 15 minutes',
    customCadence: 'Custom interval',
    hourly: 'Hourly',
    everyHours: 'Every 6 hours',
    daily: 'Daily',
    weekly: 'Weekly',
    deterministicScriptOnly: 'Deterministic Script Only',
    scriptLocalOmlx: 'Script + Local oMLX Summary',
    criticalOnly: 'Critical only',
    macosNodeTailscale: 'macos, node, tailscale, chrome, openssl',
    matchAgainstThoughtknot: 'Match against ThoughtKnot Assets',
    matchAreasOfInterest: 'Match logged Areas of Interest notes',
    areasOfInterest: 'Areas of interest',
    enableScheduledRuns: 'Enable scheduled runs',
    notCheckedReview: 'Not Checked (Review Inbox)',
    workingTrustedAuto: 'Working · Trusted (Auto-Fade)',
    alertsExampleCom: 'alerts@example.com (optional)',
    macosNotification: 'macOS Notification',
    saveWatcher: 'Save Watcher',
    cancel: 'Cancel',
    watcherId: 'Watcher ID',
    name: 'Name',
    sourceAdapter: 'Source Adapter',
    httpsFeedUrl: 'HTTPS Feed URL',
    allowedHostsSsrf: 'Allowed Hosts (SSRF guard)',
    fastmailMailbox: 'Fastmail Mailbox',
    scheduleCadence: 'Schedule Cadence',
    analysisMode: 'Analysis Mode',
    minPriorityReport: 'Min Priority to Report',
    stackKeywordsComma: 'Stack Keywords (comma-separated)',
    alertThreshold: 'Alert Threshold',
    fastmailAlertEmail: 'Fastmail Alert Email',
    captureTrustLevel: 'Capture Trust Level',
    workingAutoFade: 'Working Auto-Fade (days)',
    savedWatcher: 'Saved watcher "{name}".',
    allowedHosts: 'Allowed Hosts',
    stackKeywords: 'Stack Keywords',
    stackAssets: 'Stack assets',
    enabled: 'Enabled',
    newWatcher: 'New watcher',
    saveWatcherFailed: 'Save watcher failed: {why}',
    watchersScheduledAnalysis: '📡 Watchers & Scheduled Analysis',
    safeCaptureInto:
      'Safe capture into immutable sources/ → Clean-Room injection gate → Asset applicability triage → Cited Analysis Artefact (all not checked).',
    newWatcher2: '+ New Watcher',
    runAllDue: '▶ Run All Due',
    runningDueWatchers: 'Running due watchers…',
    completedDueWatcher: 'Completed due watcher sweep.',
    runDueWatchers: 'Run due watchers failed: {why}',
    enabledWatchers: 'Enabled Watchers',
    capturedAdvisoriesSources: 'Captured Advisories (sources/)',
    analysisArtefacts: 'Analysis Artefacts',
    raisedRisksNot: 'Raised Risks (not checked)',
    quickStarterTemplates: 'Quick starter templates:',
    noWatchersConfigured:
      'No watchers configured yet. Pick a starter template above (new watchers start disabled so you can review hosts and keywords before enabling).',
    disabled: 'Disabled',
    workingD: 'Working · {days}d',
    alerts: 'Alerts: {ways} @ {priority}+',
    alertsOff: 'Alerts: off',
    mailbox: 'Mailbox: {name}',
    security: 'Security',
    noUrl: '(no URL)',
    mode: 'Mode: {mode}',
    lastRun: 'Last run: {when}',
    neverRun: 'Never run',
    lastError: 'Last error: {error}',
    lastSweepNew:
      'Last sweep: {sources} new source(s), {applicable} applicable, {quarantined} quarantined, {risks} risk(s).',
    running: 'Running…',
    runNow: '▶ Run Now',
    watcherRunFinished: 'Watcher run finished.',
    watcherRunFailed: 'Watcher run failed: {why}',
    pause: '⏸ Pause',
    enable: '✓ Enable',
    paused: 'Paused {name}.',
    nowEnabled: 'Enabled {name}.',
    toggleFailed: 'Toggle failed: {why}',
    edit: '✎ Edit',
    openArtefact: '📄 Open Artefact',
    recentAnalysisArtefacts: '📄 Recent Analysis Artefacts (items/ · linked to sources/)',
    applicableSourceS: '{applicable} applicable · {sources} source(s) · {trust}',
  });
  const { choiceName, watcherName } = window.__TK_WORDS__.names;

  const uiState = {
    showForm: false,
    editingId: null,
    runningId: null,
    draft: null,
    /** The watcher whose form has something in it that is not saved, to open at the next drawing. */
    wanted: null,
  };

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  function statusTone(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'completed') return 'ok';
    if (s === 'error') return 'risk';
    if (s === 'no_changes') return 'brand';
    return 'warn';
  }

  function parseWorkingTtlDays(raw) {
    const trimmed = String(raw ?? '').trim();
    const parsed = trimmed === '' ? NaN : Number(trimmed);
    return Number.isFinite(parsed) ? Math.min(365, Math.max(1, Math.round(parsed))) : 30;
  }

  function makeBlankDraft(topic) {
    return {
      id: 'watch-' + Date.now().toString(36),
      topic: topic || 'workspace-main',
      name: '',
      description: '',
      enabled: false,
      trust_level: 'not checked',
      working_ttl_days: 30,
      schedule: { cadence: 'daily', interval_minutes: 1440 },
      source: { adapter: 'rss', url: '', allowed_hosts: [], mailbox: '', max_items: 20 },
      applicability: {
        use_assets: true,
        use_interests: true,
        keywords: [],
        min_severity: 'medium',
        only_exploited: false,
        skip_empty: true,
      },
      analysis: {
        mode: 'deterministic',
        model: '',
        preset_id: 'tufte-doc',
        raise_risks_at: 'high',
        raise_signals_at: 'medium',
      },
      notifications: {
        min_priority: 'high',
        macos_notify: false,
        email_to: '',
      },
    };
  }

  function buildLabeledField(labelText, control) {
    const wrap = mk('label');
    wrap.style.cssText =
      'display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;color:var(--tk-muted);';
    wrap.appendChild(mk('span', '', labelText));
    wrap.appendChild(control);
    return wrap;
  }

  /** What stands in the form for a watcher, by the names that the form is kept with. */
  const valuesOf = (w) => ({
    id: w.id || '',
    name: w.name || '',
    adapter: w.source?.adapter || 'rss',
    url: w.source?.url || '',
    hosts: Array.isArray(w.source?.allowed_hosts) ? w.source.allowed_hosts.join(', ') : '',
    mailbox: w.source?.mailbox || '',
    cadence: w.schedule?.cadence || 'daily',
    mode: w.analysis?.mode || 'deterministic',
    min_severity: w.applicability?.min_severity || 'medium',
    keywords: Array.isArray(w.applicability?.keywords) ? w.applicability.keywords.join(', ') : '',
    alert_min: w.notifications?.min_priority || 'high',
    email: w.notifications?.email_to || '',
    trust: w.trust_level || 'not checked',
    ttl: String(w.working_ttl_days ?? 30),
    assets: w.applicability?.use_assets !== false,
    interests: w.applicability?.use_interests !== false,
    macos: Boolean(w.notifications?.macos_notify),
    enabled: Boolean(w.enabled),
  });

  function renderWatcherForm({ activeTopic, callTool, onSnapshot, setStatus, onRerender }) {
    const d = uiState.draft || makeBlankDraft(activeTopic);
    const now = valuesOf(d);
    const form = mk('form', 'mm-card');
    form.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;background:var(--tk-well);margin-bottom:12px;';

    const idInp = mk('input');
    idInp.value = now.id;
    idInp.required = true;
    if (uiState.editingId) idInp.readOnly = true;

    const nameInp = mk('input');
    nameInp.value = now.name;
    nameInp.placeholder = say('eGCyber');
    nameInp.required = true;

    const adapterSel = mk('select');
    for (const [val, lbl] of [
      ['cve_delta', say('cveKevDelta')],
      ['cisa_kev', say('cisaKev')],
      ['rss', say('rssFeedHttps')],
      ['atom', say('atomFeedHttps')],
      ['json_feed', say('jsonFeedHttps')],
      ['fastmail', say('fastmailMailboxJmap')],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = now.adapter === val;
      adapterSel.appendChild(o);
    }

    const urlInp = mk('input');
    urlInp.value = now.url;
    urlInp.placeholder = 'https://www.cyber.gov.au/rss.xml';

    const hostsInp = mk('input');
    hostsInp.value = now.hosts;
    hostsInp.placeholder = 'www.cyber.gov.au';

    const mailboxInp = mk('input');
    mailboxInp.value = now.mailbox;
    mailboxInp.placeholder = say('securityFastmailOnly');

    const cadenceOptions = [
      ['15m', say('every15Minutes')],
      ['hourly', say('hourly')],
      ['6h', say('everyHours')],
      ['daily', say('daily')],
      ['weekly', say('weekly')],
      ...(now.cadence === 'custom' ? [['custom', say('customCadence')]] : []),
    ];
    const cadenceSel = mk('select');
    for (const [val, lbl] of cadenceOptions) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = now.cadence === val;
      cadenceSel.appendChild(o);
    }

    const modeSel = mk('select');
    for (const [val, lbl] of [
      ['deterministic', say('deterministicScriptOnly')],
      ['omlx', say('scriptLocalOmlx')],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = now.mode === val;
      modeSel.appendChild(o);
    }

    const minSevSel = mk('select');
    for (const [val, lbl] of [
      ['low', 'Low+'],
      ['medium', 'Medium+'],
      ['high', 'High+'],
      ['critical', say('criticalOnly')],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = now.min_severity === val;
      minSevSel.appendChild(o);
    }

    const keywordsInp = mk('input');
    keywordsInp.value = now.keywords;
    keywordsInp.placeholder = say('macosNodeTailscale');

    const assetsChk = mk('input');
    assetsChk.type = 'checkbox';
    assetsChk.checked = now.assets;
    const assetsLbl = mk('label');
    assetsLbl.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;';
    assetsLbl.append(assetsChk, mk('span', '', say('matchAgainstThoughtknot')));

    const interestsChk = mk('input');
    interestsChk.type = 'checkbox';
    interestsChk.checked = now.interests;
    const interestsLbl = mk('label');
    interestsLbl.style.cssText =
      'display:flex;align-items:center;gap:6px;font-size:calc(12px * var(--tk-text-scale, 1));';
    interestsLbl.append(interestsChk, mk('span', '', say('matchAreasOfInterest')));

    const enabledChk = mk('input');
    enabledChk.type = 'checkbox';
    enabledChk.checked = now.enabled;
    const enabledLbl = mk('label');
    enabledLbl.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;';
    enabledLbl.append(enabledChk, mk('span', '', say('enableScheduledRuns')));

    const trustLevelSel = mk('select');
    const initialTrust = now.trust;
    for (const [val, lbl] of [
      ['not checked', say('notCheckedReview')],
      ['working', say('workingTrustedAuto')],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = initialTrust === val;
      trustLevelSel.appendChild(o);
    }
    trustLevelSel.value = initialTrust;

    const ttlInp = mk('input');
    ttlInp.type = 'number';
    ttlInp.min = '1';
    ttlInp.max = '365';
    ttlInp.step = '1';
    ttlInp.value = now.ttl;
    const syncTtlDisabled = () => {
      ttlInp.disabled = trustLevelSel.value !== 'working';
    };
    syncTtlDisabled();
    trustLevelSel.onchange = syncTtlDisabled;

    const alertMinSel = mk('select');
    for (const [val, lbl] of [
      ['low', 'Low+'],
      ['medium', 'Medium+'],
      ['high', 'High+'],
      ['critical', say('criticalOnly')],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = now.alert_min === val;
      alertMinSel.appendChild(o);
    }

    const alertEmailInp = mk('input');
    alertEmailInp.type = 'email';
    alertEmailInp.value = now.email;
    alertEmailInp.placeholder = say('alertsExampleCom');

    const macosChk = mk('input');
    macosChk.type = 'checkbox';
    macosChk.checked = now.macos;
    const macosLbl = mk('label');
    macosLbl.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;';
    macosLbl.append(macosChk, mk('span', '', say('macosNotification')));

    const actions = mk('div', 'mm-icon-group');
    actions.style.gridColumn = '1 / -1';
    const saveBtn = mk('button', 'mm-icon-btn active', say('saveWatcher'));
    saveBtn.type = 'submit';
    const cancelBtn = mk('button', 'mm-icon-btn', say('cancel'));
    cancelBtn.type = 'button';
    let forgetForm = () => {};
    cancelBtn.onclick = () => {
      forgetForm();
      uiState.showForm = false;
      uiState.editingId = null;
      uiState.draft = null;
      onRerender();
    };
    actions.append(saveBtn, cancelBtn);

    form.append(
      buildLabeledField(say('watcherId'), idInp),
      buildLabeledField(say('name'), nameInp),
      buildLabeledField(say('sourceAdapter'), adapterSel),
      buildLabeledField(say('httpsFeedUrl'), urlInp),
      buildLabeledField(say('allowedHostsSsrf'), hostsInp),
      buildLabeledField(say('fastmailMailbox'), mailboxInp),
      buildLabeledField(say('scheduleCadence'), cadenceSel),
      buildLabeledField(say('analysisMode'), modeSel),
      buildLabeledField(say('minPriorityReport'), minSevSel),
      buildLabeledField(say('stackKeywordsComma'), keywordsInp),
      buildLabeledField(say('alertThreshold'), alertMinSel),
      buildLabeledField(say('fastmailAlertEmail'), alertEmailInp),
      buildLabeledField(say('captureTrustLevel'), trustLevelSel),
      buildLabeledField(say('workingAutoFade'), ttlInp),
      interestsLbl,
      assetsLbl,
      macosLbl,
      enabledLbl,
      actions,
    );

    const saveWatcher = async ({ hasMore = () => false } = {}) => {
      const keywords = keywordsInp.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const hosts = hostsInp.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const watcher = {
        id: idInp.value.trim(),
        topic: d.topic || activeTopic || 'workspace-main',
        name: nameInp.value.trim(),
        description: d.description || '',
        enabled: enabledChk.checked,
        trust_level: trustLevelSel.value,
        ...(trustLevelSel.value === 'working' ? { working_ttl_days: parseWorkingTtlDays(ttlInp.value) } : {}),
        schedule:
          cadenceSel.value === 'custom' && d.schedule?.interval_minutes
            ? { cadence: 'custom', interval_minutes: d.schedule.interval_minutes }
            : { cadence: cadenceSel.value },
        source: {
          adapter: adapterSel.value,
          url: urlInp.value.trim(),
          allowed_hosts: hosts,
          mailbox: mailboxInp.value.trim(),
          max_items: d.source?.max_items || 25,
        },
        applicability: {
          use_assets: assetsChk.checked,
          use_interests: interestsChk.checked,
          keywords,
          min_severity: minSevSel.value,
          only_exploited: Boolean(d.applicability?.only_exploited),
          skip_empty: true,
        },
        analysis: {
          mode: modeSel.value,
          model: d.analysis?.model || '',
          preset_id: d.analysis?.preset_id || 'tufte-doc',
          raise_risks_at: d.analysis?.raise_risks_at || 'high',
          raise_signals_at: d.analysis?.raise_signals_at || 'medium',
        },
        notifications: {
          min_priority: alertMinSel.value,
          macos_notify: macosChk.checked,
          email_to: alertEmailInp.value.trim(),
        },
      };
      await callTool('thoughtknot_save_watcher', { watcher });
      // Words that came while it was being saved stay on the screen.
      if (!hasMore()) {
        uiState.showForm = false;
        uiState.editingId = null;
        uiState.draft = null;
      }
      await onSnapshot();
      setStatus(say('savedWatcher', { name: watcher.name }));
    };
    const controls = [
      ['id', say('watcherId'), idInp],
      ['name', say('name'), nameInp],
      ['adapter', say('sourceAdapter'), adapterSel],
      ['url', say('httpsFeedUrl'), urlInp],
      ['hosts', say('allowedHosts'), hostsInp],
      ['mailbox', say('fastmailMailbox'), mailboxInp],
      ['cadence', say('scheduleCadence'), cadenceSel],
      ['mode', say('analysisMode'), modeSel],
      ['min_severity', say('minPriorityReport'), minSevSel],
      ['keywords', say('stackKeywords'), keywordsInp],
      ['alert_min', say('alertThreshold'), alertMinSel],
      ['email', say('fastmailAlertEmail'), alertEmailInp],
      ['trust', say('captureTrustLevel'), trustLevelSel],
      ['ttl', say('workingAutoFade'), ttlInp],
      ['interests', say('areasOfInterest'), interestsChk],
      ['assets', say('stackAssets'), assetsChk],
      ['macos', say('macosNotification'), macosChk],
      ['enabled', say('enabled'), enabledChk],
    ];
    const kept = window.__TK_FORMS__?.open({
      name: `watcher/${uiState.editingId || 'new'}`,
      title: d.name || say('newWatcher'),
      host: form,
      fields: controls.map(([key, label, control]) => ({ key, label, control })),
      isNew: !uiState.editingId,
      // Another window may have changed it since, and its change must not go without a word.
      latest: async () => {
        const topic = d.topic || activeTopic || 'workspace-main';
        const { structuredContent: snap } = await callTool('thoughtknot_app_snapshot', { topic });
        const stored = uiState.editingId && snap?.watchers?.find((one) => one.id === uiState.editingId);
        return stored ? valuesOf(stored) : null;
      },
      save: saveWatcher,
    });
    forgetForm = () => kept?.forget();
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        await (kept ? kept.save() : saveWatcher());
      } catch (err) {
        setStatus(say('saveWatcherFailed', { why: err?.message || err }));
      }
    };
    return form;
  }

  function renderWatchersLens(root, ctx) {
    const {
      activeTopic,
      watchers = [],
      templates = [],
      items = [],
      sources = [],
      risks = [],
      callTool,
      onSnapshot,
      setStatus,
      onSelect,
      onOpenReferences,
      onOpenPublisher,
      onRerender,
    } = ctx;
    if (uiState.wanted) {
      const found = watchers.find((w) => w.id === uiState.wanted);
      if (found || uiState.wanted === 'new') {
        uiState.showForm = true;
        uiState.editingId = found?.id ?? null;
        uiState.draft = found ? JSON.parse(JSON.stringify(found)) : makeBlankDraft(activeTopic);
      }
      uiState.wanted = null;
    }

    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const titleBox = mk('div');
    titleBox.appendChild(mk('h2', '', say('watchersScheduledAnalysis')));
    titleBox.appendChild(mk('p', 'mm-sub', say('safeCaptureInto')));
    head.appendChild(titleBox);

    const headBtns = mk('div', 'mm-icon-group');
    const btnNew = mk('button', 'mm-icon-btn active', say('newWatcher2'));
    btnNew.type = 'button';
    btnNew.onclick = () => {
      uiState.editingId = null;
      uiState.draft = makeBlankDraft(activeTopic);
      uiState.showForm = true;
      onRerender();
    };
    const btnRunDue = mk('button', 'mm-icon-btn', say('runAllDue'));
    btnRunDue.type = 'button';
    btnRunDue.onclick = async () => {
      try {
        setStatus(say('runningDueWatchers'));
        await callTool('thoughtknot_run_watcher', {});
        await onSnapshot();
        setStatus(say('completedDueWatcher'));
      } catch (err) {
        setStatus(say('runDueWatchers', { why: err?.message || err }));
      }
    };
    headBtns.append(btnNew, btnRunDue);
    head.appendChild(headBtns);
    card.appendChild(head);

    const artefacts = items.filter((it) => it && it.kind === 'analysis_artefact');
    const watcherSources = sources.filter(
      (s) => s?.control?.source === 'watcher_capture' || s?.properties?.reference?.ref_type === 'advisory',
    );
    const watcherRisks = risks.filter((r) => r && (r.watcher_id || r.properties?.watcher_id));

    const kpis = mk('div', 'mm-wells');
    kpis.style.marginBottom = '14px';
    for (const [lbl, val, clickFn] of [
      [say('enabledWatchers'), watchers.filter((w) => w.enabled).length + ' / ' + watchers.length, null],
      [say('capturedAdvisoriesSources'), String(watcherSources.length), onOpenReferences],
      [say('analysisArtefacts'), String(artefacts.length), onOpenPublisher],
      [say('raisedRisksNot'), String(watcherRisks.length), null],
    ]) {
      const well = mk('div', 'mm-well');
      well.appendChild(mk('div', 'mm-micro', lbl));
      well.appendChild(mk('div', 'mm-kpi-val', val));
      if (typeof clickFn === 'function') well.onclick = clickFn;
      kpis.appendChild(well);
    }
    card.appendChild(kpis);

    if (templates.length > 0) {
      const tplRow = mk('div', 'mm-icon-group');
      tplRow.style.marginBottom = '12px';
      tplRow.appendChild(mk('span', 'mm-sub', say('quickStarterTemplates')));
      for (const tpl of templates) {
        const tb = mk(
          'button',
          'mm-icon-btn',
          '+ ' + watcherName(tpl.name.replace(/^Cyber Alerts · |^Fastmail Mailbox · /, '')),
        );
        tb.type = 'button';
        tb.title = watcherName(tpl.description) || tpl.name;
        tb.onclick = () => {
          uiState.editingId = null;
          uiState.draft = {
            id: 'watch-' + tpl.template_id,
            topic: activeTopic || 'workspace-main',
            name: tpl.name,
            description: tpl.description || '',
            enabled: false,
            trust_level: tpl.trust_level || 'not checked',
            working_ttl_days: tpl.working_ttl_days ?? 30,
            schedule: Object.assign({}, tpl.schedule),
            source: Object.assign({}, tpl.source),
            applicability: Object.assign({}, tpl.applicability),
            analysis: Object.assign({}, tpl.analysis),
            notifications: Object.assign(
              { min_priority: 'high', macos_notify: false, email_to: '' },
              tpl.notifications,
            ),
          };
          uiState.showForm = true;
          onRerender();
        };
        tplRow.appendChild(tb);
      }
      card.appendChild(tplRow);
    }

    if (uiState.showForm) {
      card.appendChild(renderWatcherForm({ activeTopic, callTool, onSnapshot, setStatus, onRerender }));
    }

    if (watchers.length === 0) {
      card.appendChild(mk('p', 'mm-sub', say('noWatchersConfigured')));
    } else {
      for (const w of watchers) {
        const row = mk('div', 'tk-pub-card');
        row.style.marginBottom = '10px';
        const rh = mk('div', 'tk-pub-block-head');
        rh.appendChild(mk('strong', '', w.name || w.id));
        const badges = mk('div', 'mm-icon-group');
        badges.appendChild(
          mk('span', 'mm-badge ' + (w.enabled ? 'ok' : 'warn'), w.enabled ? say('enabled') : say('disabled')),
        );
        if (w.trust_level === 'working') {
          badges.appendChild(mk('span', 'mm-badge ok', say('workingD', { days: w.working_ttl_days || 30 })));
        }
        badges.appendChild(
          mk(
            'span',
            'mm-badge brand',
            String(w.source?.adapter || 'rss') + ' · ' + String(w.schedule?.cadence || 'daily'),
          ),
        );
        badges.appendChild(mk('span', 'mm-badge ' + statusTone(w.last_status), String(w.last_status || 'idle')));
        const alertChannels = [];
        if (w.notifications?.macos_notify) alertChannels.push('macOS');
        if (w.notifications?.email_to) alertChannels.push(w.notifications.email_to);
        const alertLabel = alertChannels.length
          ? say('alerts', { ways: alertChannels.join(' + '), priority: w.notifications?.min_priority || 'high' })
          : say('alertsOff');
        badges.appendChild(mk('span', 'mm-badge ' + (alertChannels.length ? 'brand' : 'warn'), alertLabel));
        rh.appendChild(badges);
        row.appendChild(rh);

        const targetDesc =
          w.source?.adapter === 'fastmail'
            ? say('mailbox', { name: w.source.mailbox || say('security') })
            : w.source?.url || say('noUrl');
        row.appendChild(
          mk(
            'p',
            'mm-sub',
            [
              targetDesc,
              say('mode', { mode: w.analysis?.mode || 'deterministic' }),
              w.schedule?.last_run_at
                ? say('lastRun', { when: String(w.schedule.last_run_at).slice(0, 16).replace('T', ' ') })
                : say('neverRun'),
            ].join(' · '),
          ),
        );

        if (w.last_summary) {
          const ls = w.last_summary;
          const summaryMsg = ls.error
            ? say('lastError', { error: ls.error })
            : say('lastSweepNew', {
                sources: ls.captured_sources || 0,
                applicable: ls.applicable || 0,
                quarantined: ls.quarantined || 0,
                risks: (ls.risks_created || []).length,
              });
          row.appendChild(mk('p', 'tk-pub-prose', summaryMsg));
        }

        const actions = mk('div', 'mm-icon-group');
        actions.style.marginTop = '6px';

        const runBtn = mk('button', 'mm-icon-btn active', uiState.runningId === w.id ? say('running') : say('runNow'));
        runBtn.type = 'button';
        runBtn.disabled = uiState.runningId === w.id;
        runBtn.onclick = async () => {
          uiState.runningId = w.id;
          onRerender();
          try {
            const res = await callTool('thoughtknot_run_watcher', { watcherId: w.id });
            await onSnapshot();
            setStatus(res?.content?.[0]?.text || say('watcherRunFinished'));
          } catch (err) {
            setStatus(say('watcherRunFailed', { why: err?.message || err }));
          } finally {
            uiState.runningId = null;
            onRerender();
          }
        };

        const toggleBtn = mk('button', 'mm-icon-btn', w.enabled ? say('pause') : say('enable'));
        toggleBtn.type = 'button';
        toggleBtn.onclick = async () => {
          try {
            await callTool('thoughtknot_save_watcher', { watcher: Object.assign({}, w, { enabled: !w.enabled }) });
            await onSnapshot();
            setStatus(say(w.enabled ? 'paused' : 'nowEnabled', { name: w.name }));
          } catch (err) {
            setStatus(say('toggleFailed', { why: err?.message || err }));
          }
        };

        const editBtn = mk('button', 'mm-icon-btn', say('edit'));
        editBtn.type = 'button';
        editBtn.onclick = () => {
          uiState.editingId = w.id;
          uiState.draft = JSON.parse(JSON.stringify(w));
          uiState.showForm = true;
          onRerender();
        };

        actions.append(runBtn, toggleBtn, editBtn);

        const latestArtId = w.last_summary?.artefact_id;
        const latestArt = latestArtId ? items.find((it) => it && it.id === latestArtId) : null;
        if (latestArt && onSelect) {
          const artBtn = mk('button', 'mm-icon-btn', say('openArtefact'));
          artBtn.type = 'button';
          artBtn.onclick = () => onSelect('items', latestArt);
          actions.appendChild(artBtn);
        }

        row.appendChild(actions);
        card.appendChild(row);
      }
    }

    if (artefacts.length > 0) {
      const ah = mk('h3', 'mm-sub', say('recentAnalysisArtefacts'));
      ah.style.margin = '14px 0 6px';
      card.appendChild(ah);
      for (const art of artefacts.slice(0, 8)) {
        const aRow = mk('div', 'tk-pub-card');
        aRow.style.marginBottom = '8px';
        aRow.style.cursor = 'pointer';
        const rh = mk('div', 'tk-pub-block-head');
        rh.appendChild(mk('strong', '', art.name || art.title || art.id));
        const meta = art.properties?.artefact || {};
        rh.appendChild(
          mk(
            'span',
            'mm-badge brand',
            say('applicableSourceS', {
              applicable: meta.applicable_count || 0,
              sources: (meta.source_ids || []).length,
              trust: choiceName(art.trust_status || 'not checked'),
            }),
          ),
        );
        aRow.appendChild(rh);
        aRow.onclick = () => onSelect && onSelect('items', art);
        card.appendChild(aRow);
      }
    }

    root.appendChild(card);
  }

  window.__TK_WATCHERS__ = {
    renderWatchersLens,
    showForm: (name) => (uiState.wanted = name.slice('watcher/'.length)),
  };
})();
