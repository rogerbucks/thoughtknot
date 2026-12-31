// Shared native WebAuthn Passkeys client module for ThoughtKnot (/ and /app).
// Zero innerHTML, zero third-party client libraries, zero CDN calls.
(function (root) {
  const say = window.__TK_WORDS__.wordsFor('passkeyClient', {
    unableCheckPasskey: 'Unable to check passkey status.',
    never: 'Never',
    unknown: 'Unknown',
    passkey: 'Passkey',
    synced: 'Synced',
    deviceBound: 'Device-bound',
    backedUp: 'Backed up',
    addedLastUsed: '{provider} · Added {added} · Last used {used}',
    unknownPasskeyProvider: 'Unknown passkey provider',
    rename: 'Rename',
    delete: 'Delete',
    passkeyNickname: 'Passkey nickname',
    save: 'Save',
    cancel: 'Cancel',
    renamedPasskey: 'Renamed passkey to "{nextName}".',
    renameFailed: 'Rename failed: {what}',
    passkeyRemoved: 'Passkey removed.',
    deleteFailed: 'Delete failed: {what}',
    loadingPasskeys: 'Loading passkeys…',
    unableLoadPasskeys: 'Unable to load passkeys: {what}',
    addPasskey: '+ Add Passkey',
    passkeysNotSupported: 'Passkeys are not supported in this browser; keep using your access code.',
    worksPasswordIcloud: 'Works with 1Password, iCloud Keychain, Bitwarden, Google, or hardware keys.',
    followYourBrowser: 'Follow your browser or password manager prompt to save a passkey…',
    passkeySetupCancelled: 'Passkey setup cancelled.',
    addedPasskey: 'Added passkey "{name}".',
    addPasskeyFailed: 'Add passkey failed: {what}',
    noPasskeysRegistered: 'No passkeys registered yet.',
    signThoughtknot: 'Sign In to ThoughtKnot',
    signPasskey: '🔑 Sign in with Passkey',
    passkeyAccountOptional: 'Passkey account (optional)',
    accessCodeFallback: 'Access code (fallback)',
    sign: 'Sign In',
    passkeySignFailed: 'Passkey sign-in failed.',
    enterYourAccess: 'Enter your access code or use Passkey.',
    signFailed: 'Sign-in failed.',
    signInUnavailable: 'Passkey sign-in unavailable.',
    verificationFailed: 'Passkey verification failed.',
    notSupported: 'This browser does not support WebAuthn passkeys.',
    alreadyRegistered: 'A passkey is already registered on this device.',
    wrongAddress: 'Open http://localhost or HTTPS *.ts.net for Passkeys.',
    couldNotCreate: 'Could not create passkey.',
    signInCancelled: 'Sign-in cancelled.',
    invalidCode: 'Invalid access code.',
    provePasskey: 'First show that it is you, with a passkey that you have already.',
    proveCode: 'Type the access code of ThoughtKnot to show that it is you.',
    accessCode: 'Access code',
    goOn: 'Go on',
    makeIt: 'Save the new passkey',
    nowNew: 'Thank you. Now save the new one.',
    notChanged: 'Nothing was changed.',
  });

  let conditionalAbort = null;
  let lastConditionalOpts = null;
  let activeAuthDialogPromise = null;

  function mk(doc, tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function isValidBase64Url(value) {
    return typeof value === 'string' && value.length > 0 && value.length % 4 !== 1 && /^[A-Za-z0-9_-]+$/.test(value);
  }

  function base64UrlToBytes(b64url) {
    const s = String(b64url || '')
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    const bin = atob(s + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToBase64Url(buf) {
    if (!buf) return '';
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function hasWebAuthn() {
    return Boolean(typeof window !== 'undefined' && window.PublicKeyCredential && navigator.credentials);
  }

  function parseCreationOptions(json) {
    const PKC = hasWebAuthn() ? window.PublicKeyCredential : null;
    if (PKC && typeof PKC.parseCreationOptionsFromJSON === 'function') {
      return PKC.parseCreationOptionsFromJSON(json);
    }
    const copy = { ...json };
    copy.challenge = base64UrlToBytes(json.challenge);
    if (json.user && json.user.id) copy.user = { ...json.user, id: base64UrlToBytes(json.user.id) };
    if (Array.isArray(json.excludeCredentials)) {
      copy.excludeCredentials = json.excludeCredentials.map((c) => ({ ...c, id: base64UrlToBytes(c.id) }));
    }
    return copy;
  }

  function parseRequestOptions(json) {
    const PKC = hasWebAuthn() ? window.PublicKeyCredential : null;
    if (PKC && typeof PKC.parseRequestOptionsFromJSON === 'function') {
      return PKC.parseRequestOptionsFromJSON(json);
    }
    const copy = { ...json };
    copy.challenge = base64UrlToBytes(json.challenge);
    if (Array.isArray(json.allowCredentials)) {
      copy.allowCredentials = json.allowCredentials.map((c) => ({ ...c, id: base64UrlToBytes(c.id) }));
    }
    return copy;
  }

  function serializeCredential(cred) {
    if (cred && typeof cred.toJSON === 'function') return cred.toJSON();
    const r = cred.response;
    const response = { clientDataJSON: bytesToBase64Url(r.clientDataJSON) };
    if (r.attestationObject) {
      response.attestationObject = bytesToBase64Url(r.attestationObject);
      if (typeof r.getTransports === 'function') response.transports = r.getTransports();
    } else {
      response.authenticatorData = bytesToBase64Url(r.authenticatorData);
      response.signature = bytesToBase64Url(r.signature);
      if (r.userHandle) response.userHandle = bytesToBase64Url(r.userHandle);
    }
    return {
      id: cred.id || bytesToBase64Url(cred.rawId),
      rawId: bytesToBase64Url(cred.rawId),
      type: cred.type || 'public-key',
      response,
      clientExtensionResults:
        typeof cred.getClientExtensionResults === 'function' ? cred.getClientExtensionResults() : {},
    };
  }

  async function getPasskeyCapabilities() {
    if (!hasWebAuthn()) {
      return {
        supported: false,
        conditionalGet: false,
        passkeyPlatformAuthenticator: false,
        signalUnknownCredential: false,
        signalAllAcceptedCredentials: false,
      };
    }
    let caps = {};
    const PKC = window.PublicKeyCredential;
    if (typeof PKC.getClientCapabilities === 'function') {
      try {
        caps = (await PKC.getClientCapabilities()) || {};
      } catch {
        caps = {};
      }
    } else {
      try {
        if (typeof PKC.isConditionalMediationAvailable === 'function') {
          caps.conditionalGet = await PKC.isConditionalMediationAvailable();
        }
        if (typeof PKC.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
          caps.passkeyPlatformAuthenticator = await PKC.isUserVerifyingPlatformAuthenticatorAvailable();
        }
      } catch {
        caps = {};
      }
    }
    return {
      supported: true,
      conditionalGet: caps.conditionalGet === true,
      passkeyPlatformAuthenticator: caps.passkeyPlatformAuthenticator === true,
      signalUnknownCredential: typeof PKC.signalUnknownCredential === 'function',
      signalAllAcceptedCredentials: typeof PKC.signalAllAcceptedCredentials === 'function',
    };
  }

  async function signalUnknownCredentialSafe(rpId, credentialId) {
    const PKC = hasWebAuthn() ? window.PublicKeyCredential : null;
    if (!PKC || typeof PKC.signalUnknownCredential !== 'function') return;
    if (!rpId || !isValidBase64Url(credentialId)) return;
    try {
      await PKC.signalUnknownCredential({ rpId, credentialId });
    } catch (err) {
      console.warn('signalUnknownCredential warning:', err);
    }
  }

  async function signalAllAcceptedCredentialsSafe(rpId, userId, credentialIds) {
    const PKC = hasWebAuthn() ? window.PublicKeyCredential : null;
    if (!PKC || typeof PKC.signalAllAcceptedCredentials !== 'function') return;
    const ids = Array.isArray(credentialIds) ? credentialIds : [];
    if (!rpId || !isValidBase64Url(userId) || !ids.every(isValidBase64Url)) {
      console.warn('signalAllAcceptedCredentials skipped: valid server rpId, userId, and credential IDs required.');
      return;
    }
    try {
      await PKC.signalAllAcceptedCredentials({ rpId, userId, allAcceptedCredentialIds: ids });
    } catch (err) {
      console.warn('signalAllAcceptedCredentials warning:', err);
    }
  }

  async function fetchPasskeyStatus() {
    const res = await fetch('/api/auth/passkeys/status', { credentials: 'same-origin' });
    if (!res.ok) return { supported: false, hasPasskeys: false, count: 0, reason: say('unableCheckPasskey') };
    return res.json();
  }

  function abortConditionalSignIn() {
    if (conditionalAbort) {
      conditionalAbort.abort();
      conditionalAbort = null;
    }
  }

  async function requestLoginOptions() {
    const res = await fetch('/api/auth/passkeys/login/options', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || say('signInUnavailable'));
    return data;
  }

  async function verifyLoginResponse(challengeId, encoded, serverRpId) {
    const res = await fetch('/api/auth/passkeys/login/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeId, response: encoded }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 404) await signalUnknownCredentialSafe(serverRpId, encoded.id);
      const err = new Error(data.error || say('verificationFailed'));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function startConditionalSignIn(opts = {}) {
    lastConditionalOpts = opts;
    abortConditionalSignIn();
    const caps = await getPasskeyCapabilities();
    if (!caps.supported || !caps.conditionalGet) return false;
    const status = opts.status || (await fetchPasskeyStatus());
    if (!status.supported || !status.hasPasskeys) return false;
    let payload;
    try {
      payload = await requestLoginOptions();
    } catch {
      return false;
    }
    const controller = new AbortController();
    conditionalAbort = controller;
    const publicKey = parseRequestOptions(payload.options);
    const serverRpId = publicKey.rpId || payload.options?.rpId || status.rpId;
    try {
      const cred = await navigator.credentials.get({
        publicKey,
        signal: controller.signal,
        mediation: 'conditional',
      });
      if (!cred) return false;
      const verified = await verifyLoginResponse(payload.challengeId, serializeCredential(cred), serverRpId);
      if (typeof opts.onSuccess === 'function') opts.onSuccess(verified);
      return true;
    } catch (err) {
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return false;
      if (typeof opts.onError === 'function') opts.onError(err);
      return false;
    } finally {
      if (conditionalAbort === controller) conditionalAbort = null;
    }
  }

  async function signInWithPasskey(opts = {}) {
    abortConditionalSignIn();
    const payload = await requestLoginOptions();
    const publicKey = parseRequestOptions(payload.options);
    const serverRpId = publicKey.rpId || payload.options?.rpId;
    const controller = new AbortController();
    let cred;
    try {
      cred = await navigator.credentials.get({ publicKey, signal: controller.signal });
    } catch (err) {
      if (opts.rearm !== false && lastConditionalOpts) void startConditionalSignIn(lastConditionalOpts);
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return { cancelled: true };
      throw new Error((err && err.message) || say('passkeySignFailed'), { cause: err });
    }
    if (!cred) return { cancelled: true };
    return verifyLoginResponse(payload.challengeId, serializeCredential(cred), serverRpId);
  }

  /** Answers a question of src/ask-again.mjs with the passkey. Null when the user said no, or this browser can't. */
  async function answerAgain({ challengeId, options }) {
    if (!hasWebAuthn()) return null;
    abortConditionalSignIn();
    try {
      const cred = await navigator.credentials.get({ publicKey: parseRequestOptions(options) });
      return cred ? { challengeId, response: serializeCredential(cred) } : null;
    } catch {
      return null;
    }
  }

  /**
   * Changing the passkeys asks who it is. `run(proof)` makes the change. `box` is where the access code is typed when
   * there is no passkey to ask for, or it was not taken. Null when the user stopped.
   */
  async function provingIt(box, { apiCall, notify, action, id, name }, run) {
    const doc = box.ownerDocument;
    const { again } = await apiCall('/api/host/passkeys/again', { method: 'POST', body: { action, id, name } });
    let why = say('proveCode');
    if (again) {
      notify(say('provePasskey'));
      const proof = await answerAgain(again);
      if (proof) {
        try {
          return await run(proof, true);
        } catch (err) {
          if (err.status !== 403) throw err;
          why = err.message;
        }
      }
    }
    for (;;) {
      notify(why);
      const secret = await typedCode(doc, box);
      if (secret === null) return null;
      try {
        return await run({ secret }, false);
      } catch (err) {
        if (err.status !== 403) throw err;
        why = err.message;
      }
    }
  }

  function typedCode(doc, box) {
    return new Promise((resolve) => {
      const form = mk(doc, 'form', 'passkey-rename-row');
      const code = mk(doc, 'input');
      Object.assign(code, { type: 'password', autocomplete: 'current-password', required: true });
      code.setAttribute('aria-label', say('accessCode'));
      code.placeholder = say('accessCode');
      const go = mk(doc, 'button', 'btn-tiny btn-primary mm-icon-btn', say('goOn'));
      go.type = 'submit';
      const stop = mk(doc, 'button', 'btn-tiny mm-icon-btn', say('cancel'));
      stop.type = 'button';
      const end = (answer) => {
        form.remove();
        resolve(answer);
      };
      form.onsubmit = (ev) => {
        ev.preventDefault();
        end(code.value);
      };
      stop.onclick = () => end(null);
      form.append(code, go, stop);
      box.append(form);
      code.focus();
    });
  }

  /** A browser makes a passkey only right after a click, and the first passkey took that one. */
  function waitForClick(doc, box) {
    return new Promise((resolve) => {
      const make = mk(doc, 'button', 'btn-primary mm-icon-btn', say('makeIt'));
      make.type = 'button';
      make.onclick = () => {
        make.remove();
        resolve();
      };
      box.append(make);
      make.focus();
    });
  }

  async function registerPasskey({ apiCall, box, notify = () => {}, name = '' }) {
    const caps = await getPasskeyCapabilities();
    if (!caps.supported) throw new Error(say('notSupported'));
    let hasAsked = false;
    const payload = await provingIt(box, { apiCall, notify, action: 'add' }, (proof, isPasskey) => {
      hasAsked = isPasskey;
      return apiCall('/api/host/passkeys/register/options', { method: 'POST', body: { proof } });
    });
    if (!payload) return { cancelled: true };
    if (hasAsked) {
      notify(say('nowNew'));
      await waitForClick(box.ownerDocument, box);
    }
    notify(say('followYourBrowser'));
    const publicKey = parseCreationOptions(payload.options);
    const serverRpId = (publicKey.rp && publicKey.rp.id) || (payload.options.rp && payload.options.rp.id);
    let cred;
    try {
      cred = await navigator.credentials.create({ publicKey });
    } catch (err) {
      if (err && err.name === 'InvalidStateError') {
        throw new Error(say('alreadyRegistered'), { cause: err });
      }
      if (err && err.name === 'SecurityError') {
        throw new Error(say('wrongAddress'), { cause: err });
      }
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return { cancelled: true };
      throw new Error((err && err.message) || say('couldNotCreate'), { cause: err });
    }
    const encoded = serializeCredential(cred);
    try {
      return await apiCall('/api/host/passkeys/register/verify', {
        method: 'POST',
        body: { challengeId: payload.challengeId, response: encoded, name },
      });
    } catch (err) {
      await signalUnknownCredentialSafe(serverRpId, encoded.id);
      throw err;
    }
  }

  function formatPasskeyDate(ts) {
    if (!ts) return say('never');
    try {
      return window.__TK_REGION__.region().dayOfInstant(ts) || say('unknown');
    } catch {
      return say('unknown');
    }
  }

  function renderCredentialRow(doc, cred, { apiCall, reload, notify, box }) {
    const url = `/api/host/passkeys/${encodeURIComponent(cred.id)}`;
    const change = (about, method) =>
      provingIt(box, { apiCall, notify, id: cred.id, ...about }, (proof) =>
        apiCall(url, { method, body: { ...(about.name ? { name: about.name } : {}), proof } }),
      );
    const row = mk(doc, 'div', 'passkey-row');
    const main = mk(doc, 'div', 'passkey-row-main');
    const head = mk(doc, 'div', 'passkey-row-head');
    head.appendChild(mk(doc, 'strong', 'passkey-name', cred.name || cred.providerLabel || say('passkey')));
    const deviceLabel = cred.credentialDeviceType === 'multiDevice' ? say('synced') : say('deviceBound');
    head.appendChild(mk(doc, 'span', 'badge', deviceLabel));
    if (cred.credentialBackedUp) head.appendChild(mk(doc, 'span', 'badge', say('backedUp')));
    main.appendChild(head);
    const meta = mk(
      doc,
      'div',
      'muted passkey-meta',
      say('addedLastUsed', {
        provider: cred.providerLabel || say('unknownPasskeyProvider'),
        added: formatPasskeyDate(cred.registeredAt),
        used: formatPasskeyDate(cred.lastUsedAt),
      }),
    );
    main.appendChild(meta);
    row.appendChild(main);

    const actions = mk(doc, 'div', 'passkey-row-actions');
    const renameBtn = mk(doc, 'button', 'btn-tiny mm-icon-btn', say('rename'));
    renameBtn.type = 'button';
    const delBtn = mk(doc, 'button', 'btn-tiny mm-icon-btn', say('delete'));
    delBtn.type = 'button';

    renameBtn.onclick = () => {
      main.textContent = '';
      const editRow = mk(doc, 'div', 'passkey-rename-row');
      const inp = mk(doc, 'input');
      inp.type = 'text';
      inp.value = cred.name || '';
      inp.maxLength = 80;
      inp.setAttribute('aria-label', say('passkeyNickname'));
      const saveBtn = mk(doc, 'button', 'btn-tiny btn-primary mm-icon-btn', say('save'));
      saveBtn.type = 'button';
      const cancelBtn = mk(doc, 'button', 'btn-tiny mm-icon-btn', say('cancel'));
      cancelBtn.type = 'button';
      cancelBtn.onclick = () => reload();
      saveBtn.onclick = async () => {
        const nextName = inp.value.trim();
        if (!nextName) return;
        saveBtn.disabled = true;
        try {
          if (!(await change({ action: 'rename', name: nextName }, 'PUT'))) {
            notify(say('notChanged'));
            saveBtn.disabled = false;
            return;
          }
          notify(say('renamedPasskey', { nextName }));
          await reload();
        } catch (err) {
          notify(say('renameFailed', { what: err.message || err }));
          saveBtn.disabled = false;
        }
      };
      editRow.append(inp, saveBtn, cancelBtn);
      main.appendChild(editRow);
      inp.focus();
    };

    delBtn.onclick = async () => {
      delBtn.disabled = true;
      try {
        const res = await change({ action: 'remove' }, 'DELETE');
        if (!res) {
          notify(say('notChanged'));
          delBtn.disabled = false;
          return;
        }
        notify(say('passkeyRemoved'));
        await signalAllAcceptedCredentialsSafe(res.rpId, res.userId, res.remainingIds || []);
        await reload(false);
      } catch (err) {
        notify(say('deleteFailed', { what: err.message || err }));
        delBtn.disabled = false;
      }
    };

    actions.append(renameBtn, delBtn);
    row.appendChild(actions);
    return row;
  }

  async function mountPasskeyManager(container, { apiCall, onStatus } = {}) {
    const doc = container.ownerDocument || document;
    const msgEl = mk(doc, 'p', 'muted passkey-status', say('loadingPasskeys'));
    const notify = (text) => {
      msgEl.textContent = text || '';
      if (typeof onStatus === 'function') onStatus(text);
    };
    const box = mk(doc, 'div', 'passkey-prove');
    const load = async (syncSignal = true) => {
      container.textContent = '';
      box.textContent = '';
      const caps = await getPasskeyCapabilities();
      let data;
      try {
        data = await apiCall('/api/host/passkeys');
      } catch (err) {
        container.appendChild(mk(doc, 'p', 'form-error', say('unableLoadPasskeys', { what: err.message || err })));
        return;
      }
      const list = Array.isArray(data.credentials) ? data.credentials : [];
      if (!data.supported && data.reason) container.appendChild(mk(doc, 'p', 'recovery-box', data.reason));

      const bar = mk(doc, 'div', 'passkey-toolbar');
      const addBtn = mk(doc, 'button', 'btn-primary mm-icon-btn', say('addPasskey'));
      addBtn.type = 'button';
      const canAdd = Boolean(data.supported && caps.supported);
      addBtn.hidden = !canAdd;
      if (!canAdd && data.supported) {
        bar.appendChild(mk(doc, 'span', 'muted', say('passkeysNotSupported')));
      } else if (canAdd) {
        bar.appendChild(mk(doc, 'span', 'muted', say('worksPasswordIcloud')));
      }
      addBtn.onclick = async () => {
        addBtn.disabled = true;
        try {
          const out = await registerPasskey({ apiCall, box, notify });
          if (out && out.cancelled) {
            notify(say('passkeySetupCancelled'));
          } else {
            notify(say('addedPasskey', { name: (out && out.credential && out.credential.name) || say('passkey') }));
            await load(false);
            return;
          }
        } catch (err) {
          notify(say('addPasskeyFailed', { what: err.message || err }));
        } finally {
          addBtn.disabled = false;
        }
      };
      bar.appendChild(addBtn);
      container.appendChild(bar);

      const listWrap = mk(doc, 'div', 'passkey-list');
      if (list.length === 0) {
        listWrap.appendChild(mk(doc, 'p', 'muted', say('noPasskeysRegistered')));
      } else {
        for (const cred of list)
          listWrap.appendChild(renderCredentialRow(doc, cred, { apiCall, reload: load, notify, box }));
      }
      container.appendChild(listWrap);
      msgEl.textContent = '';
      container.append(msgEl, box);
      if (syncSignal && data.rpId && data.userId) {
        void signalAllAcceptedCredentialsSafe(
          data.rpId,
          data.userId,
          list.map((c) => c.id),
        );
      }
    };
    await load(true);
  }

  function ensureAuthDialog(doc) {
    let dlg = doc.getElementById('tk-auth-dialog');
    if (dlg) return dlg;
    dlg = mk(doc, 'dialog', 'tk-modal-dialog tk-auth-dialog');
    dlg.id = 'tk-auth-dialog';
    dlg.setAttribute('aria-labelledby', 'tk-auth-title');

    const title = mk(doc, 'h1', 'tk-dialog-title', say('signThoughtknot'));
    title.id = 'tk-auth-title';
    const hint = mk(doc, 'p', 'recovery-box tk-auth-hint', '');
    hint.id = 'tk-auth-hint';
    hint.hidden = true;

    const passkeyWrap = mk(doc, 'div', 'auth-passkey-block');
    const passkeyBtn = mk(doc, 'button', 'btn-primary mm-icon-btn active', say('signPasskey'));
    passkeyBtn.type = 'button';
    passkeyBtn.id = 'tk-auth-passkey-btn';
    passkeyWrap.appendChild(passkeyBtn);

    const form = mk(doc, 'form', 'tk-auth-form');
    form.id = 'tk-auth-form';
    form.method = 'dialog';
    form.noValidate = true;

    const userLabel = mk(doc, 'label', 'settings-field');
    userLabel.htmlFor = 'tk-auth-username';
    userLabel.textContent = say('passkeyAccountOptional');
    const userInput = mk(doc, 'input');
    userInput.id = 'tk-auth-username';
    userInput.name = 'username';
    userInput.type = 'text';
    // eslint-disable-next-line thoughtknot/words-in-a-list -- a code for the browser
    userInput.autocomplete = 'username webauthn';
    userInput.autofocus = true;
    userInput.setAttribute('aria-describedby', 'tk-auth-title');

    const pwLabel = mk(doc, 'label', 'settings-field');
    pwLabel.htmlFor = 'tk-auth-secret';
    pwLabel.textContent = say('accessCodeFallback');
    const pwInput = mk(doc, 'input');
    pwInput.id = 'tk-auth-secret';
    pwInput.name = 'password';
    pwInput.type = 'password';
    pwInput.autocomplete = 'current-password';

    const errBox = mk(doc, 'p', 'form-error', '');
    errBox.id = 'tk-auth-error';
    errBox.setAttribute('role', 'alert');
    errBox.hidden = true;

    const actions = mk(doc, 'div', 'dialog-actions');
    const cancelBtn = mk(doc, 'button', 'btn-secondary mm-icon-btn', say('cancel'));
    cancelBtn.type = 'button';
    cancelBtn.id = 'tk-auth-cancel';
    const submitBtn = mk(doc, 'button', 'btn-primary mm-icon-btn', say('sign'));
    submitBtn.type = 'submit';
    actions.append(cancelBtn, submitBtn);

    form.append(userLabel, userInput, pwLabel, pwInput, errBox, actions);
    dlg.append(title, hint, passkeyWrap, form);
    doc.body.appendChild(dlg);
    return dlg;
  }

  function openNativeAuthDialog() {
    if (activeAuthDialogPromise) return activeAuthDialogPromise;
    activeAuthDialogPromise = new Promise((resolve, reject) => {
      const doc = document;
      const dlg = ensureAuthDialog(doc);
      const hint = doc.getElementById('tk-auth-hint');
      const passkeyBtn = doc.getElementById('tk-auth-passkey-btn');
      const userInput = doc.getElementById('tk-auth-username');
      const pwInput = doc.getElementById('tk-auth-secret');
      const errBox = doc.getElementById('tk-auth-error');
      const cancelBtn = doc.getElementById('tk-auth-cancel');
      const form = doc.getElementById('tk-auth-form');

      let settled = false;
      const finish = (ok, val) => {
        if (settled) return;
        settled = true;
        abortConditionalSignIn();
        activeAuthDialogPromise = null;
        dlg.returnValue = '';
        if (dlg.open) dlg.close();
        if (!ok) return void reject(val);
        resolve(val);
        // Whoever asked for it goes on first. Then every button that says whether the user is signed in can catch up.
        setTimeout(() => window.dispatchEvent?.(new Event('tk-signed-in')), 0);
      };
      const showErr = (msg) => {
        errBox.textContent = msg || '';
        errBox.hidden = !msg;
      };

      showErr('');
      pwInput.value = '';
      userInput.value = '';
      passkeyBtn.hidden = true;
      hint.hidden = true;

      cancelBtn.onclick = () => finish(false, new Error(say('signInCancelled')));
      dlg.onclose = () => {
        if (!settled) finish(false, new Error(say('signInCancelled')));
      };
      passkeyBtn.onclick = async () => {
        showErr('');
        passkeyBtn.disabled = true;
        try {
          const out = await signInWithPasskey();
          if (out && out.cancelled) return;
          finish(true, out);
        } catch (err) {
          showErr(err.message || say('passkeySignFailed'));
        } finally {
          passkeyBtn.disabled = false;
        }
      };
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        showErr('');
        const secret = pwInput.value;
        if (!secret) {
          showErr(say('enterYourAccess'));
          pwInput.focus();
          return;
        }
        try {
          const r = await fetch('/api/auth/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ secret }),
          });
          const data = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(data.error || say('invalidCode'));
          finish(true, data);
        } catch (err) {
          showErr(err.message || say('signFailed'));
        }
      };

      if (!dlg.open) dlg.showModal();
      void fetchPasskeyStatus().then((status) => {
        if (settled) return;
        if (!status.supported && status.reason) {
          hint.textContent = status.reason;
          hint.hidden = false;
          passkeyBtn.hidden = true;
        } else if (status.supported && status.hasPasskeys) {
          passkeyBtn.hidden = false;
          void startConditionalSignIn({
            status,
            onSuccess: (verified) => finish(true, verified),
            onError: (err) => showErr(err.message || say('passkeySignFailed')),
          });
        }
      });
    });
    return activeAuthDialogPromise;
  }

  const api = {
    isValidBase64Url,
    base64UrlToBytes,
    bytesToBase64Url,
    parseCreationOptions,
    parseRequestOptions,
    serializeCredential,
    getPasskeyCapabilities,
    signalUnknownCredentialSafe,
    signalAllAcceptedCredentialsSafe,
    fetchPasskeyStatus,
    abortConditionalSignIn,
    startConditionalSignIn,
    signInWithPasskey,
    answerAgain,
    registerPasskey,
    formatPasskeyDate,
    mountPasskeyManager,
    openNativeAuthDialog,
  };
  if (typeof root === 'object' && root) root.__TK_PASSKEYS__ = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
