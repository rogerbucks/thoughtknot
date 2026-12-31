// ThoughtKnot Watchers & Scheduled Analysis UI (Flow 1D + 2A).
// Zero innerHTML; plain-language cards, 1-click cyber/feed templates, Run Now, and direct links to sources/ & artefacts.
(function () {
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
    nameInp.placeholder = 'e.g. Cyber Alerts (CISA KEV)';
    nameInp.required = true;

    const adapterSel = mk('select');
    for (const [val, lbl] of [
      ['cisa_kev', 'CISA KEV (JSON)'],
      ['rss', 'RSS Feed (HTTPS)'],
      ['atom', 'Atom Feed (HTTPS)'],
      ['json_feed', 'JSON Feed (HTTPS)'],
      ['fastmail', 'Fastmail Mailbox (JMAP)'],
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
    mailboxInp.placeholder = 'Security (Fastmail only)';

    const cadenceSel = mk('select');
    for (const [val, lbl] of [
      ['hourly', 'Hourly'],
      ['6h', 'Every 6 hours'],
      ['daily', 'Daily'],
      ['weekly', 'Weekly'],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = now.cadence === val;
      cadenceSel.appendChild(o);
    }

    const modeSel = mk('select');
    for (const [val, lbl] of [
      ['deterministic', 'Deterministic Script Only'],
      ['omlx', 'Script + Local oMLX Summary'],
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
      ['critical', 'Critical only'],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = now.min_severity === val;
      minSevSel.appendChild(o);
    }

    const keywordsInp = mk('input');
    keywordsInp.value = now.keywords;
    keywordsInp.placeholder = 'macos, node, tailscale, chrome, openssl';

    const assetsChk = mk('input');
    assetsChk.type = 'checkbox';
    assetsChk.checked = now.assets;
    const assetsLbl = mk('label');
    assetsLbl.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;';
    assetsLbl.append(assetsChk, mk('span', '', 'Match against ThoughtKnot Assets'));

    const enabledChk = mk('input');
    enabledChk.type = 'checkbox';
    enabledChk.checked = now.enabled;
    const enabledLbl = mk('label');
    enabledLbl.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;';
    enabledLbl.append(enabledChk, mk('span', '', 'Enable scheduled runs'));

    const trustLevelSel = mk('select');
    const initialTrust = now.trust;
    for (const [val, lbl] of [
      ['not checked', 'Not Checked (Review Inbox)'],
      ['working', 'Working · Trusted (Auto-Fade)'],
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
      ['critical', 'Critical only'],
    ]) {
      const o = mk('option', '', lbl);
      o.value = val;
      o.selected = now.alert_min === val;
      alertMinSel.appendChild(o);
    }

    const alertEmailInp = mk('input');
    alertEmailInp.type = 'email';
    alertEmailInp.value = now.email;
    alertEmailInp.placeholder = 'alerts@example.com (optional)';

    const macosChk = mk('input');
    macosChk.type = 'checkbox';
    macosChk.checked = now.macos;
    const macosLbl = mk('label');
    macosLbl.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;';
    macosLbl.append(macosChk, mk('span', '', 'macOS Notification'));

    const actions = mk('div', 'mm-icon-group');
    actions.style.gridColumn = '1 / -1';
    const saveBtn = mk('button', 'mm-icon-btn active', 'Save Watcher');
    saveBtn.type = 'submit';
    const cancelBtn = mk('button', 'mm-icon-btn', 'Cancel');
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
      buildLabeledField('Watcher ID', idInp),
      buildLabeledField('Name', nameInp),
      buildLabeledField('Source Adapter', adapterSel),
      buildLabeledField('HTTPS Feed URL', urlInp),
      buildLabeledField('Allowed Hosts (SSRF guard)', hostsInp),
      buildLabeledField('Fastmail Mailbox', mailboxInp),
      buildLabeledField('Schedule Cadence', cadenceSel),
      buildLabeledField('Analysis Mode', modeSel),
      buildLabeledField('Min Priority to Report', minSevSel),
      buildLabeledField('Stack Keywords (comma-separated)', keywordsInp),
      buildLabeledField('Alert Threshold', alertMinSel),
      buildLabeledField('Fastmail Alert Email', alertEmailInp),
      buildLabeledField('Capture Trust Level', trustLevelSel),
      buildLabeledField('Working Auto-Fade (days)', ttlInp),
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
        schedule: { cadence: cadenceSel.value },
        source: {
          adapter: adapterSel.value,
          url: urlInp.value.trim(),
          allowed_hosts: hosts,
          mailbox: mailboxInp.value.trim(),
          max_items: d.source?.max_items || 25,
        },
        applicability: {
          use_assets: assetsChk.checked,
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
      setStatus('Saved watcher "' + watcher.name + '".');
    };
    const controls = [
      ['id', 'Watcher ID', idInp],
      ['name', 'Name', nameInp],
      ['adapter', 'Source Adapter', adapterSel],
      ['url', 'HTTPS Feed URL', urlInp],
      ['hosts', 'Allowed Hosts', hostsInp],
      ['mailbox', 'Fastmail Mailbox', mailboxInp],
      ['cadence', 'Schedule Cadence', cadenceSel],
      ['mode', 'Analysis Mode', modeSel],
      ['min_severity', 'Min Priority to Report', minSevSel],
      ['keywords', 'Stack Keywords', keywordsInp],
      ['alert_min', 'Alert Threshold', alertMinSel],
      ['email', 'Fastmail Alert Email', alertEmailInp],
      ['trust', 'Capture Trust Level', trustLevelSel],
      ['ttl', 'Working Auto-Fade (days)', ttlInp],
      ['assets', 'Stack assets', assetsChk],
      ['macos', 'macOS Notification', macosChk],
      ['enabled', 'Enabled', enabledChk],
    ];
    const kept = window.__TK_FORMS__?.open({
      name: `watcher/${uiState.editingId || 'new'}`,
      title: d.name || 'New watcher',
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
        setStatus('Save watcher failed: ' + (err?.message || err));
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
    titleBox.appendChild(mk('h2', '', '📡 Watchers & Scheduled Analysis'));
    titleBox.appendChild(
      mk(
        'p',
        'mm-sub',
        'Safe capture into immutable sources/ → Clean-Room injection gate → Asset applicability triage → Cited Analysis Artefact (all not checked).',
      ),
    );
    head.appendChild(titleBox);

    const headBtns = mk('div', 'mm-icon-group');
    const btnNew = mk('button', 'mm-icon-btn active', '+ New Watcher');
    btnNew.type = 'button';
    btnNew.onclick = () => {
      uiState.editingId = null;
      uiState.draft = makeBlankDraft(activeTopic);
      uiState.showForm = true;
      onRerender();
    };
    const btnRunDue = mk('button', 'mm-icon-btn', '▶ Run All Due');
    btnRunDue.type = 'button';
    btnRunDue.onclick = async () => {
      try {
        setStatus('Running due watchers…');
        await callTool('thoughtknot_run_watcher', {});
        await onSnapshot();
        setStatus('Completed due watcher sweep.');
      } catch (err) {
        setStatus('Run due watchers failed: ' + (err?.message || err));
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
      ['Enabled Watchers', watchers.filter((w) => w.enabled).length + ' / ' + watchers.length, null],
      ['Captured Advisories (sources/)', String(watcherSources.length), onOpenReferences],
      ['Analysis Artefacts', String(artefacts.length), onOpenPublisher],
      ['Raised Risks (not checked)', String(watcherRisks.length), null],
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
      tplRow.appendChild(mk('span', 'mm-sub', 'Quick starter templates:'));
      for (const tpl of templates) {
        const tb = mk('button', 'mm-icon-btn', '+ ' + tpl.name.replace(/^Cyber Alerts · |^Fastmail Mailbox · /, ''));
        tb.type = 'button';
        tb.title = tpl.description || tpl.name;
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
      card.appendChild(
        mk(
          'p',
          'mm-sub',
          'No watchers configured yet. Pick a starter template above (new watchers start disabled so you can review hosts and keywords before enabling).',
        ),
      );
    } else {
      for (const w of watchers) {
        const row = mk('div', 'tk-pub-card');
        row.style.marginBottom = '10px';
        const rh = mk('div', 'tk-pub-block-head');
        rh.appendChild(mk('strong', '', w.name || w.id));
        const badges = mk('div', 'mm-icon-group');
        badges.appendChild(mk('span', 'mm-badge ' + (w.enabled ? 'ok' : 'warn'), w.enabled ? 'Enabled' : 'Disabled'));
        if (w.trust_level === 'working') {
          badges.appendChild(mk('span', 'mm-badge ok', `Working · ${w.working_ttl_days || 30}d`));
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
          ? 'Alerts: ' + alertChannels.join(' + ') + ' @ ' + (w.notifications?.min_priority || 'high') + '+'
          : 'Alerts: off';
        badges.appendChild(mk('span', 'mm-badge ' + (alertChannels.length ? 'brand' : 'warn'), alertLabel));
        rh.appendChild(badges);
        row.appendChild(rh);

        const targetDesc =
          w.source?.adapter === 'fastmail'
            ? 'Mailbox: ' + (w.source.mailbox || 'Security')
            : w.source?.url || '(no URL)';
        row.appendChild(
          mk(
            'p',
            'mm-sub',
            targetDesc +
              ' · Mode: ' +
              (w.analysis?.mode || 'deterministic') +
              (w.schedule?.last_run_at
                ? ' · Last run: ' + String(w.schedule.last_run_at).slice(0, 16).replace('T', ' ')
                : ' · Never run'),
          ),
        );

        if (w.last_summary) {
          const ls = w.last_summary;
          const summaryMsg = ls.error
            ? 'Last error: ' + ls.error
            : `Last sweep: ${ls.captured_sources || 0} new source(s), ${ls.applicable || 0} applicable, ${ls.quarantined || 0} quarantined, ${(ls.risks_created || []).length} risk(s).`;
          row.appendChild(mk('p', 'tk-pub-prose', summaryMsg));
        }

        const actions = mk('div', 'mm-icon-group');
        actions.style.marginTop = '6px';

        const runBtn = mk('button', 'mm-icon-btn active', uiState.runningId === w.id ? 'Running…' : '▶ Run Now');
        runBtn.type = 'button';
        runBtn.disabled = uiState.runningId === w.id;
        runBtn.onclick = async () => {
          uiState.runningId = w.id;
          onRerender();
          try {
            const res = await callTool('thoughtknot_run_watcher', { watcherId: w.id });
            await onSnapshot();
            setStatus(res?.content?.[0]?.text || 'Watcher run finished.');
          } catch (err) {
            setStatus('Watcher run failed: ' + (err?.message || err));
          } finally {
            uiState.runningId = null;
            onRerender();
          }
        };

        const toggleBtn = mk('button', 'mm-icon-btn', w.enabled ? '⏸ Pause' : '✓ Enable');
        toggleBtn.type = 'button';
        toggleBtn.onclick = async () => {
          try {
            await callTool('thoughtknot_save_watcher', { watcher: Object.assign({}, w, { enabled: !w.enabled }) });
            await onSnapshot();
            setStatus((w.enabled ? 'Paused ' : 'Enabled ') + w.name + '.');
          } catch (err) {
            setStatus('Toggle failed: ' + (err?.message || err));
          }
        };

        const editBtn = mk('button', 'mm-icon-btn', '✎ Edit');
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
          const artBtn = mk('button', 'mm-icon-btn', '📄 Open Artefact');
          artBtn.type = 'button';
          artBtn.onclick = () => onSelect('items', latestArt);
          actions.appendChild(artBtn);
        }

        row.appendChild(actions);
        card.appendChild(row);
      }
    }

    if (artefacts.length > 0) {
      const ah = mk('h3', 'mm-sub', '📄 Recent Analysis Artefacts (items/ · linked to sources/)');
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
            `${meta.applicable_count || 0} applicable · ${(meta.source_ids || []).length} source(s) · ${art.trust_status || 'not checked'}`,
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
