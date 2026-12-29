// Host-only App Settings & Encrypted Secrets entry screen for ThoughtKnot PWA.
// Calls GET/PUT /api/host/settings behind HttpOnly session + CSRF; never displays raw secrets.

function mk(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

const SECRET_META = [
  { key: 'fastmailToken', label: 'Fastmail Read-Only API Token', placeholder: 'Paste new Fastmail read-only token…' },
  { key: 'sqlcipherToken', label: 'SQLCipher Daemon Bearer Token', placeholder: 'Paste new SQLCipher token…' },
  { key: 'omlxApiKey', label: 'oMLX Local API Key (optional)', placeholder: 'Paste local oMLX key if required…' },
];

function buildLabeledInput({ id = '', label, value = '', type = 'text', placeholder = '', hint = '', attrs = {} }) {
  const wrap = mk('div', 'settings-field');
  const lbl = mk('label', 'settings-label', label);
  const inp = mk('input');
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
    const hintEl = mk('span', 'muted', hint);
    if (id) {
      hintEl.id = `${id}-hint`;
      inp.setAttribute('aria-describedby', hintEl.id);
    }
    wrap.appendChild(hintEl);
  }
  return { wrap, inp };
}

export function bindSettingsScreen({ dialog, btnOpen, api, setStatus }) {
  if (!dialog || !btnOpen) return;

  const activeControllers = new Set();

  function abortActiveTests() {
    for (const ctrl of activeControllers) ctrl.abort();
    activeControllers.clear();
  }

  dialog.addEventListener('close', abortActiveTests);

  function buildConnectionTestControl({ connector, buttonLabel, getPayload, isStartupAware = false }) {
    const wrap = mk('div', 'conn-test-bar');
    const row = mk('div', 'conn-test-controls');
    const testBtn = mk('button', 'btn-secondary btn-tiny', buttonLabel);
    testBtn.type = 'button';
    const cancelBtn = mk('button', 'btn-tiny', 'Cancel');
    cancelBtn.type = 'button';
    cancelBtn.hidden = true;
    const progress = mk('progress', 'conn-test-progress');
    progress.hidden = true;
    progress.setAttribute('aria-label', buttonLabel);
    const elapsed = mk('span', 'muted conn-test-elapsed');
    elapsed.hidden = true;
    row.append(testBtn, cancelBtn, progress, elapsed);

    const statusEl = mk('div', 'conn-test-status');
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

  async function openAndRender() {
    dialog.textContent = '';
    dialog.appendChild(mk('p', 'muted', 'Loading encrypted App Settings…'));
    dialog.showModal();
    try {
      const snap = await api('/api/host/settings');
      renderForm(snap);
    } catch (err) {
      dialog.textContent = '';
      dialog.appendChild(mk('h3', '', 'App Settings'));
      dialog.appendChild(mk('p', 'muted', `Unable to load settings: ${err?.message || err}`));
      const closeBtn = mk('button', 'btn-secondary', 'Close');
      closeBtn.type = 'button';
      closeBtn.onclick = () => dialog.close();
      dialog.appendChild(closeBtn);
    }
  }

  function renderForm(snap) {
    abortActiveTests();
    dialog.textContent = '';
    const cfg = snap.settings || {};
    const secrets = snap.secrets || {};
    const secretInputs = new Map();
    const pendingClears = new Set();
    const form = mk('form', 'settings-form');

    form.appendChild(mk('h3', '', 'App Settings & Encrypted Secrets'));
    form.appendChild(
      mk(
        'p',
        'muted',
        'Non-secret settings save to thoughtknot.json. All connector secrets are sealed in secrets.sealed.json (AES-256-GCM) with one master key in macOS Keychain — separate from Tier 1 private/ and never sent to AI or MCP tools.',
      ),
    );
    if (snap.locked) {
      form.appendChild(
        mk(
          'p',
          'recovery-box',
          'Existing secrets.sealed.json is locked (master key unavailable in Keychain). Saving a new secret requires Keychain access.',
        ),
      );
    }

    const secGeneral = mk('fieldset', 'settings-group');
    secGeneral.appendChild(mk('legend', '', 'General & Endpoints'));
    const fVault = buildLabeledInput({
      id: 'settings-vault-root',
      label: 'Vault Root Folder',
      value: cfg.vaultRoot || '',
      placeholder: '~/.thoughtknot/vault',
    });
    const fSqlUrl = buildLabeledInput({
      id: 'settings-sqlcipher-url',
      label: 'SQLCipher Daemon URL',
      value: cfg.sqlcipherUrl || 'http://127.0.0.1:8788',
      placeholder: 'http://127.0.0.1:8788',
    });
    const testSqlCipher = buildConnectionTestControl({
      connector: 'sqlcipher',
      buttonLabel: 'Test SQLCipher Connection',
      getPayload: () => ({
        url: fSqlUrl.inp.value.trim(),
        token: secretInputs.get('sqlcipherToken')?.value.trim() || undefined,
        useSavedSecret: !pendingClears.has('sqlcipherToken'),
      }),
    });
    const fOmlxUrl = buildLabeledInput({
      id: 'settings-omlx-url',
      label: 'Local oMLX Vision URL',
      value: cfg.omlxUrl || 'http://127.0.0.1:8080/v1',
      placeholder: 'http://127.0.0.1:8080/v1',
    });
    const fOmlxWait = buildLabeledInput({
      id: 'settings-omlx-wait',
      label: 'oMLX Startup Wait (seconds)',
      value: String(cfg.omlxStartupWaitSec ?? 30),
      type: 'number',
      hint: 'Wait up to this many seconds if oMLX is starting or loading a model.',
      attrs: { min: 0, max: 120, step: 5 },
    });
    const testOmlx = buildConnectionTestControl({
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
    const fStepInWrap = mk('label', 'settings-field settings-checkbox');
    const fStepIn = mk('input');
    fStepIn.type = 'checkbox';
    fStepIn.checked = Boolean(cfg.stepInOnDoubleClick);
    fStepInWrap.append(fStepIn, mk('span', 'settings-label', 'Double-click to step into nested containers'));
    secGeneral.append(fVault.wrap, fSqlUrl.wrap, testSqlCipher, fOmlxUrl.wrap, fOmlxWait.wrap, testOmlx, fStepInWrap);
    form.appendChild(secGeneral);

    const secTls = mk('fieldset', 'settings-group');
    secTls.appendChild(mk('legend', '', 'Local HTTPS (TLS)'));
    const tlsRow = mk('div', 'settings-secret-head');
    tlsRow.appendChild(mk('span', 'settings-label', 'Transport Status'));
    tlsRow.appendChild(mk('span', 'badge', snap.tlsEnabled ? 'HTTPS Active 🔒' : 'HTTP Loopback'));
    const fTlsCert = buildLabeledInput({
      label: 'TLS Certificate Path (.pem)',
      value: cfg.tlsCertPath || '',
      placeholder: '~/.config/thoughtknot/tls/thoughtknot-cert.pem',
    });
    const fTlsKey = buildLabeledInput({
      label: 'TLS Private Key Path (.pem, mode 0600)',
      value: cfg.tlsKeyPath || '',
      placeholder: '~/.config/thoughtknot/tls/thoughtknot-key.pem',
      hint: 'Run "npm run tls-init --workspace packages/thoughtknot" to generate a local certificate, then restart ThoughtKnot.',
    });
    secTls.append(tlsRow, fTlsCert.wrap, fTlsKey.wrap);
    form.appendChild(secTls);

    const secFastmail = mk('fieldset', 'settings-group');
    secFastmail.appendChild(mk('legend', '', 'Fastmail References Capture'));
    const fMailbox = buildLabeledInput({
      id: 'settings-fastmail-mailbox',
      label: 'Fastmail Mailbox / Label',
      value: cfg.fastmailMailbox || 'References',
      placeholder: 'References',
    });
    const fJmapUrl = buildLabeledInput({
      id: 'settings-fastmail-url',
      label: 'Fastmail JMAP Session URL',
      value: cfg.fastmailSessionUrl || 'https://api.fastmail.com/jmap/session',
      placeholder: 'https://api.fastmail.com/jmap/session',
    });
    const testFastmail = buildConnectionTestControl({
      connector: 'fastmail',
      buttonLabel: 'Test Fastmail Connection',
      getPayload: () => ({
        url: fJmapUrl.inp.value.trim(),
        mailbox: fMailbox.inp.value.trim(),
        token: secretInputs.get('fastmailToken')?.value.trim() || undefined,
        useSavedSecret: !pendingClears.has('fastmailToken'),
      }),
    });
    const fMarkers = buildLabeledInput({
      id: 'settings-tier1-markers',
      label: 'Extra Tier 1 Skip Markers (comma-separated)',
      value: Array.isArray(cfg.tier1Markers) ? cfg.tier1Markers.join(', ') : '',
      placeholder: 'e.g. family trust, clinic',
      hint: 'Messages matching Tier 1 markers are skipped when pulling into Tier 2 research/.',
    });
    secFastmail.append(fMailbox.wrap, fJmapUrl.wrap, testFastmail, fMarkers.wrap);
    form.appendChild(secFastmail);

    const secSecrets = mk('fieldset', 'settings-group');
    secSecrets.appendChild(mk('legend', '', 'Encrypted App Secrets (AES-256-GCM · Keychain Master Key)'));

    const extraKeys = Object.keys(secrets).filter((k) => !SECRET_META.some((m) => m.key === k));
    const allSecretRows = [
      ...SECRET_META,
      ...extraKeys.map((key) => ({ key, label: `Custom Secret: ${key}`, placeholder: `Replace ${key}…` })),
    ];

    for (const meta of allSecretRows) {
      const info = secrets[meta.key] || { configured: false, updatedAt: null };
      const row = mk('div', 'settings-secret-row');
      const head = mk('div', 'settings-secret-head');
      head.appendChild(mk('span', 'settings-label', meta.label));
      const badge = mk('span', 'badge', info.configured ? 'Configured ✓' : 'Not set');
      head.appendChild(badge);
      if (info.configured) {
        const clearBtn = mk('button', 'btn-tiny', 'Clear');
        clearBtn.type = 'button';
        clearBtn.onclick = () => {
          if (pendingClears.has(meta.key)) {
            pendingClears.delete(meta.key);
            badge.textContent = 'Configured ✓';
            clearBtn.textContent = 'Clear';
          } else {
            pendingClears.add(meta.key);
            badge.textContent = 'Will clear on save';
            clearBtn.textContent = 'Undo';
          }
        };
        head.appendChild(clearBtn);
      }
      row.appendChild(head);
      const inp = mk('input');
      inp.type = 'password';
      inp.autocomplete = 'new-password';
      inp.placeholder = info.configured ? 'Leave blank to keep existing sealed secret' : meta.placeholder;
      secretInputs.set(meta.key, inp);
      row.appendChild(inp);
      secSecrets.appendChild(row);
    }

    const customWrap = mk('div', 'settings-custom-secret');
    const customName = mk('input');
    customName.type = 'text';
    customName.placeholder = 'Add custom secret name (e.g. bankFeedKey)';
    const customVal = mk('input');
    customVal.type = 'password';
    customVal.autocomplete = 'new-password';
    customVal.placeholder = 'Secret value (sealed on save)';
    customWrap.append(customName, customVal);
    secSecrets.appendChild(customWrap);
    form.appendChild(secSecrets);

    const secPasskeys = mk('fieldset', 'settings-group');
    secPasskeys.appendChild(mk('legend', '', 'Passkeys (WebAuthn · 1Password, iCloud Keychain & Hardware Keys)'));
    const passkeysHost = mk('div', 'passkeys-host');
    secPasskeys.appendChild(passkeysHost);
    form.appendChild(secPasskeys);
    if (window.__TK_PASSKEYS__?.mountPasskeyManager) {
      void window.__TK_PASSKEYS__.mountPasskeyManager(passkeysHost, { apiCall: api, onStatus: setStatus });
    } else {
      passkeysHost.appendChild(mk('p', 'muted', 'Passkey manager unavailable in this browser.'));
    }

    const statusMsg = mk('p', 'muted', '');
    form.appendChild(statusMsg);

    const actions = mk('div', 'dialog-actions');
    const cancelBtn = mk('button', 'btn-secondary', 'Close');
    cancelBtn.type = 'button';
    cancelBtn.onclick = () => dialog.close();
    const saveBtn = mk('button', 'btn-primary', 'Save Encrypted Settings');
    saveBtn.type = 'submit';
    actions.append(cancelBtn, saveBtn);
    form.appendChild(actions);

    form.onsubmit = async (ev) => {
      ev.preventDefault();
      saveBtn.disabled = true;
      statusMsg.textContent = 'Sealing settings…';
      try {
        const nextSecrets = {};
        for (const [k, inp] of secretInputs.entries()) {
          const val = inp.value.trim();
          if (val) {
            nextSecrets[k] = val;
            pendingClears.delete(k);
          }
        }
        const cKey = customName.value.trim();
        const cVal = customVal.value.trim();
        if (cKey && cVal) nextSecrets[cKey] = cVal;
        const markers = fMarkers.inp.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const updated = await api('/api/host/settings', {
          method: 'PUT',
          body: {
            settings: {
              vaultRoot: fVault.inp.value.trim(),
              sqlcipherUrl: fSqlUrl.inp.value.trim(),
              omlxUrl: fOmlxUrl.inp.value.trim(),
              omlxStartupWaitSec:
                fOmlxWait.inp.value.trim() === ''
                  ? 30
                  : Math.max(0, Math.min(120, Math.round(Number(fOmlxWait.inp.value)))),
              tlsCertPath: fTlsCert.inp.value.trim(),
              tlsKeyPath: fTlsKey.inp.value.trim(),
              stepInOnDoubleClick: Boolean(fStepIn.checked),
              fastmailMailbox: fMailbox.inp.value.trim() || 'References',
              fastmailSessionUrl: fJmapUrl.inp.value.trim(),
              tier1Markers: markers,
            },
            secrets: nextSecrets,
            clearSecrets: [...pendingClears],
          },
        });
        renderForm(updated);
        setStatus('Saved App Settings and sealed secrets (secrets.sealed.json).');
      } catch (err) {
        statusMsg.textContent = `Save failed: ${err?.message || err}`;
        saveBtn.disabled = false;
      }
    };

    dialog.appendChild(form);
  }

  btnOpen.onclick = () => {
    void openAndRender();
  };
}
