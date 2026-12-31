// Shared zero-innerHTML blocking Setup & Repair screen for ThoughtKnot (MCP App & local host).
(function () {
  const say = window.__TK_WORDS__.wordsFor('setupRepairUi', {
    found: 'Found: {foundPath}',
    expected: 'Expected: {expectedPath}',
    setupRepairRequired: 'Setup & Repair Required',
    thoughtknotStoppedInstead:
      'ThoughtKnot stopped instead of guessing or silently falling back so your data stays safe.',
    runRepairYour: 'Run repair on your local ThoughtKnot host',
    migrateLegacyData: '1. Migrate legacy data (recommended)',
    movesLegacyVault:
      'Moves legacy vault data, copies settings into thoughtknot.json, archives old files (never deletes), and copies legacy Keychain entries to canonical names.',
    migrateLegacyData2: 'Migrate Legacy Data',
    migrationComplete: 'Migration complete.',
    restartThoughtknotFinish: 'Restart ThoughtKnot to finish switching to canonical paths.',
    migrationFailed: 'Migration failed: {what}',
    pointExistingFolder: 'Point to existing folder',
    saveExistingVault: 'Save an existing vault folder path into thoughtknot.json.',
    existingVaultFolder: 'Existing vault folder path',
    useFolder: 'Use This Folder',
    savedVaultFolder: 'Saved vault folder. Restart ThoughtKnot to apply.',
    couldNotUse: 'Could not use folder: {what}',
    startFresh: 'Start fresh',
    archiveLegacyConfig: 'Archive legacy config/folder safely and start a clean ThoughtKnot vault',
    startFresh2: 'Start Fresh',
    freshVaultInitialised: 'Fresh vault initialised. Restart ThoughtKnot to apply.',
    startFreshFailed: 'Start fresh failed: {what}',
    reCheckStatus: '↻ Re-check Status',
  });

  function mk(doc, tag, cls, text) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function renderActionResult(doc, box, msg, isError) {
    box.textContent = '';
    box.hidden = false;
    box.className = isError ? 'mm-card form-error' : 'mm-card';
    box.style.cssText =
      'padding:10px 12px;border-left:4px solid ' +
      (isError ? 'var(--tk-risk, #dc2626)' : 'var(--tk-ok, #16a34a)') +
      ';';
    if (Array.isArray(msg)) {
      for (const line of msg) box.appendChild(mk(doc, 'div', 'mm-sub', line));
    } else {
      box.appendChild(mk(doc, 'div', 'mm-sub', msg));
    }
  }

  function renderIssueCard(doc, issue) {
    const card = mk(doc, 'div', 'mm-well');
    card.style.cssText =
      'padding:10px 12px;border-radius:calc(10px * var(--tk-corner, 1));border:1px solid var(--tk-border, #cbd5e1);display:flex;flex-direction:column;gap:4px;';
    card.appendChild(mk(doc, 'strong', '', issue.title || issue.code));
    card.appendChild(mk(doc, 'p', 'mm-sub', issue.detail || ''));
    if (issue.foundPath) {
      card.appendChild(mk(doc, 'div', 'mm-sub', say('found', { foundPath: issue.foundPath })));
    }
    if (issue.expectedPath) {
      card.appendChild(mk(doc, 'div', 'mm-sub', say('expected', { expectedPath: issue.expectedPath })));
    }
    if (Array.isArray(issue.envVars) && issue.envVars.length > 0) {
      const list = mk(doc, 'ul', 'mm-sub');
      list.style.cssText = 'margin:4px 0 0 18px;padding:0;';
      for (const pair of issue.envVars) {
        list.appendChild(mk(doc, 'li', '', pair.legacy + ' → ' + pair.canonical));
      }
      card.appendChild(list);
    }
    if (Array.isArray(issue.services) && issue.services.length > 0) {
      const list = mk(doc, 'ul', 'mm-sub');
      list.style.cssText = 'margin:4px 0 0 18px;padding:0;';
      for (const svc of issue.services) {
        list.appendChild(mk(doc, 'li', '', svc.label + ': ' + svc.legacy + ' → ' + svc.canonical));
      }
      card.appendChild(list);
    }
    return card;
  }

  function renderSetupRepairPanel(root, opts) {
    const doc = (opts && opts.doc) || document;
    const status = (opts && opts.setupStatus) || { issues: [], canMigrate: false, canonical: {} };
    const hostApiAvailable = Boolean(opts && opts.hostApiAvailable);
    const onMigrate = opts && opts.onMigrate;
    const onPointFolder = opts && opts.onPointFolder;
    const onStartFresh = opts && opts.onStartFresh;
    const onRecheck = opts && opts.onRecheck;

    root.textContent = '';
    const wrap = mk(doc, 'section', 'mm-card');
    wrap.style.cssText =
      'max-width:760px;margin:16px auto;padding:18px 20px;border-top:4px solid var(--tk-warn, #d97706);display:flex;flex-direction:column;gap:14px;';
    wrap.setAttribute('role', 'alert');

    const head = mk(doc, 'div');
    head.appendChild(mk(doc, 'h2', '', say('setupRepairRequired')));
    head.appendChild(mk(doc, 'p', 'mm-sub', say('thoughtknotStoppedInstead')));
    wrap.appendChild(head);

    const issuesWrap = mk(doc, 'div');
    issuesWrap.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
    for (const issue of status.issues || []) {
      issuesWrap.appendChild(renderIssueCard(doc, issue));
    }
    wrap.appendChild(issuesWrap);

    const feedback = mk(doc, 'div');
    feedback.hidden = true;
    wrap.appendChild(feedback);

    if (!hostApiAvailable) {
      const note = mk(doc, 'div', 'mm-well');
      note.style.cssText =
        'padding:10px 12px;border-radius:calc(10px * var(--tk-corner, 1));border:1px solid var(--tk-border, #cbd5e1);display:flex;flex-direction:column;gap:6px;';
      note.appendChild(mk(doc, 'strong', '', say('runRepairYour')));
      note.appendChild(
        mk(
          doc,
          'p',
          'mm-sub',
          'Open http://127.0.0.1:8787 (or http://127.0.0.1:8787/app) to migrate legacy data, pick an existing folder, or start fresh. File and Keychain changes stay local and never cross MCP.',
        ),
      );
      wrap.appendChild(note);
    } else {
      const actionsWrap = mk(doc, 'div');
      actionsWrap.style.cssText = 'display:flex;flex-direction:column;gap:12px;';

      if (status.canMigrate && typeof onMigrate === 'function') {
        const migCard = mk(doc, 'div', 'mm-well');
        migCard.style.cssText =
          'padding:12px;border-radius:calc(10px * var(--tk-corner, 1));border:1px solid var(--tk-border, #cbd5e1);display:flex;flex-direction:column;gap:8px;';
        migCard.appendChild(mk(doc, 'strong', '', say('migrateLegacyData')));
        migCard.appendChild(mk(doc, 'p', 'mm-sub', say('movesLegacyVault')));
        const migBtn = mk(doc, 'button', 'mm-icon-btn active btn-primary', say('migrateLegacyData2'));
        migBtn.type = 'button';
        migBtn.onclick = async () => {
          migBtn.disabled = true;
          try {
            const res = await onMigrate();
            const lines = (res && res.actions && res.actions.length ? res.actions : [say('migrationComplete')]).concat(
              res && res.restartRequired ? [say('restartThoughtknotFinish')] : [],
            );
            renderActionResult(doc, feedback, lines, false);
          } catch (err) {
            renderActionResult(doc, feedback, say('migrationFailed', { what: err?.message || err }), true);
          } finally {
            migBtn.disabled = false;
          }
        };
        migCard.appendChild(migBtn);
        actionsWrap.appendChild(migCard);
      }

      if (typeof onPointFolder === 'function') {
        const ptrCard = mk(doc, 'div', 'mm-well');
        ptrCard.style.cssText =
          'padding:12px;border-radius:calc(10px * var(--tk-corner, 1));border:1px solid var(--tk-border, #cbd5e1);display:flex;flex-direction:column;gap:8px;';
        ptrCard.appendChild(mk(doc, 'strong', '', say('pointExistingFolder')));
        ptrCard.appendChild(mk(doc, 'p', 'mm-sub', say('saveExistingVault')));
        const row = mk(doc, 'div');
        row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
        const inp = mk(doc, 'input');
        inp.type = 'text';
        inp.placeholder = (status.canonical && status.canonical.vaultRoot) || '~/.thoughtknot/vault';
        inp.value = (status.legacy && status.legacy.vaultExists && status.legacy.vaultPath) || '';
        inp.style.cssText = 'flex:1;min-width:220px;';
        inp.setAttribute('aria-label', say('existingVaultFolder'));
        const ptrBtn = mk(doc, 'button', 'mm-icon-btn btn-secondary', say('useFolder'));
        ptrBtn.type = 'button';
        ptrBtn.onclick = async () => {
          ptrBtn.disabled = true;
          try {
            const res = await onPointFolder(inp.value.trim());
            renderActionResult(doc, feedback, (res && res.actions) || [say('savedVaultFolder')], false);
          } catch (err) {
            renderActionResult(doc, feedback, say('couldNotUse', { what: err?.message || err }), true);
          } finally {
            ptrBtn.disabled = false;
          }
        };
        row.append(inp, ptrBtn);
        ptrCard.appendChild(row);
        actionsWrap.appendChild(ptrCard);
      }

      if (typeof onStartFresh === 'function') {
        const freshCard = mk(doc, 'div', 'mm-well');
        freshCard.style.cssText =
          'padding:12px;border-radius:calc(10px * var(--tk-corner, 1));border:1px solid var(--tk-border, #cbd5e1);display:flex;flex-direction:column;gap:8px;';
        freshCard.appendChild(mk(doc, 'strong', '', say('startFresh')));
        const lbl = mk(doc, 'label', 'mm-sub');
        lbl.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;';
        const chk = mk(doc, 'input');
        chk.type = 'checkbox';
        lbl.append(chk, doc.createTextNode(say('archiveLegacyConfig')));
        const freshBtn = mk(doc, 'button', 'mm-icon-btn btn-secondary', say('startFresh2'));
        freshBtn.type = 'button';
        freshBtn.disabled = true;
        chk.onchange = () => {
          freshBtn.disabled = !chk.checked;
        };
        freshBtn.onclick = async () => {
          if (!chk.checked) return;
          freshBtn.disabled = true;
          try {
            const res = await onStartFresh();
            renderActionResult(doc, feedback, (res && res.actions) || [say('freshVaultInitialised')], false);
          } catch (err) {
            renderActionResult(doc, feedback, say('startFreshFailed', { what: err?.message || err }), true);
            freshBtn.disabled = !chk.checked;
          }
        };
        freshCard.append(lbl, freshBtn);
        actionsWrap.appendChild(freshCard);
      }

      wrap.appendChild(actionsWrap);
    }

    if (typeof onRecheck === 'function') {
      const foot = mk(doc, 'div');
      foot.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';
      const recheckBtn = mk(doc, 'button', 'mm-icon-btn btn-secondary', say('reCheckStatus'));
      recheckBtn.type = 'button';
      recheckBtn.onclick = async () => {
        recheckBtn.disabled = true;
        try {
          await onRecheck();
        } finally {
          recheckBtn.disabled = false;
        }
      };
      foot.appendChild(recheckBtn);
      wrap.appendChild(foot);
    }

    root.appendChild(wrap);
    return wrap;
  }

  window.__TK_SETUP_REPAIR__ = { renderSetupRepairPanel };
})();
