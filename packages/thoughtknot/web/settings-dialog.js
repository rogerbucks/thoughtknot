// Unified Tabbed, Searchable Settings Dialog for ThoughtKnot (/, /app, and Antigravity MCP App).
// Zero innerHTML, strict host-vs-MCP secret boundary, ARIA tablist navigation, live cross-tab search.
(function (root) {
  const say = window.__TK_WORDS__.wordsFor('settingsDialog', {
    appearance: 'Appearance',
    languageRegion: 'Language & Region',
    generalWorkspace: 'General',
    vaultBackupSync: 'Notes and backup',
    connectorsEndpoints: 'Connectors & Endpoints',
    securitySecrets: 'Security & Secrets',
    fastmailReadOnly: 'Fastmail Read-Only API Token',
    pasteNewFastmail: 'Paste new Fastmail read-only token…',
    fastmailJmapEmail: 'fastmail jmap email token api secret keychain sealed references',
    sqlcipherDaemonBearer: 'SQLCipher Daemon Bearer Token',
    pasteNewSqlcipher: 'Paste new SQLCipher token…',
    sqlcipherDatabaseDaemon: 'sqlcipher database daemon bearer token secret keychain sealed',
    omlxLocalApi: 'oMLX Local API Key (optional)',
    pasteLocalOmlx: 'Paste local oMLX key if required…',
    omlxVisionOcr: 'omlx vision ocr ai local api key token secret keychain sealed',
    cancel: 'Cancel',
    waitingOmlxStartup: 'Waiting for oMLX startup… {sec}s / {maxSec}s',
    testingS: 'Testing… {sec}s',
    connected: 'Connected.',
    connectionTestFailed: 'Connection test failed.',
    connectionTestCancelled: 'Connection test cancelled.',
    testFailed: 'Test failed: {what}',
    appearanceModeT: 'Appearance Mode (⌥⇧T)',
    auto: 'Auto',
    light: 'Light',
    dark: 'Dark',
    lookNotKept: 'This window can’t keep these choices now, so they go back when it closes.',
    followsSystemColor: 'Follows system color scheme on Auto. Changes at once.',
    themeMode: 'Theme & Mode',
    appearanceModeAuto: 'Appearance Mode Auto Light Dark',
    switchBetweenAuto: 'Switch between auto, light, and dark color scheme',
    themeModeDark: 'theme mode dark light auto color scheme appearance night day',
    accessibility: 'Accessibility',
    textSize: 'Text size',
    makeWordsSmaller: 'Make words smaller or bigger, from 80% to 200%',
    fontLargerBigger: 'font larger bigger smaller words read eyes vision accessibility',
    corners: 'Corners',
    squareSlightlyRounded: 'Square, slightly rounded or round',
    cornerRoundRounded: 'corner round rounded square radius shape button card pill look',
    lettering: 'Lettering',
    arbuxDevice: 'Arbux or Device',
    fontTypefaceLetters: 'font typeface letters lettering arbux system device standard look',
    icons: 'Icons',
    plainColourEmoji: 'Emoji in menus, plain, or emoji everywhere',
    iconEmojiPicture: 'icon emoji picture plain colour color symbol look',
    accessibilityView: 'Accessibility view',
    strongerContrastFocus: 'Stronger contrast, focus ring, bigger buttons, words beside icons',
    wcagYContrast: 'wcag a11y contrast focus target icon labels vision motor keyboard',
    lessScreen: 'Less on screen',
    oneNextStep: 'One next step and one part of a screen at a time',
    focusCalmQuiet: 'focus calm quiet simple busy adhd overwhelmed declutter',
    reminders: 'Reminders',
    remindersQuietTime: 'Reminders and quiet time',
    turnRemindersSet: 'Turn reminders on, and set when they wait',
    notifyNotificationAlert: 'notify notification alert nudge bell snooze do not disturb later due',
    help: 'Help',
    research: 'Research',
    researchSteps: 'Research steps',
    offerSteps: 'Offer hypothesis, finding and thesis',
    hypothesisThesis: 'research hypothesis evidence finding thesis workspace',
    helpWelcome: 'Help and welcome',
    openHelpShow: 'Open help, or show the welcome again',
    howGuideTour: 'how to guide tour tutorial learn start support',
    checkMyApp: 'Check my app, and copy problem report',
    testEverythingWorks: 'Test that everything works, or copy what went wrong',
    healthTestStatus: 'health test status backup bug error fault crash broken log support troubleshoot fix',
    quickThemePairs: 'Quick Theme Pairs',
    blueCockpit: 'Blue Cockpit',
    reading: 'Reading',
    warmFocus: 'Warm Focus',
    blueCockpitReading: 'Blue Cockpit, Reading, Warm Focus paired light and dark palettes',
    themePairPalette: 'theme pair palette blue cockpit reading warm focus colors',
    lightDarkTheme: 'Light & Dark Theme Slots',
    lightSlot: 'Light Slot',
    blueWhite: 'Blue & White',
    softPaper: 'Soft Paper',
    warmLinen: 'Warm Linen',
    darkSlot: 'Dark Slot',
    midnightSlate: 'Midnight Slate',
    nearBlack: 'Near Black',
    deepForest: 'Deep Forest',
    blueWhiteSoft: 'Blue & White, Soft Paper, Warm Linen, Midnight Slate, Near Black, Deep Forest',
    themeSlotLight: 'theme slot light dark palette soft paper warm linen midnight slate near black deep forest',
    typographyLight: 'Typography (LIGHT side)',
    typographyDark: 'Typography (DARK side)',
    bodySize: 'Body Size',
    bodyWeight: 'Body Weight',
    headingWeight: 'Heading Weight',
    smallSize: 'Small Size',
    smallWeight: 'Small Weight',
    resetDisplayDefaults: '↺ Reset Display Defaults',
    typography: 'Typography',
    'crisp-day': 'crisp day',
    'anti-glare': 'anti glare',
    compact: 'compact',
    'large-read': 'large read',
    typographyPresetsWeights: 'Typography Presets & Weights',
    bodySizeBody: 'Body size, body weight, heading weight, small size, small weight per side',
    fontTypographySize: 'font typography size weight arbux crisp reading compact heading body text',
    uiZoom: 'UI Zoom',
    decreaseUiZoom: 'Decrease UI zoom',
    uiZoomPercentage: 'UI zoom percentage',
    increaseUiZoom: 'Increase UI zoom',
    reset: 'Reset 100%',
    alsoControlledFrom: 'Also controlled from the top bar or ⌘+ / ⌘− / ⌘0.',
    scaleZoom: 'Scale & Zoom',
    adjustInterfaceScaling: 'Adjust interface scaling from 50% to 150%',
    zoomScaleMagnify: 'zoom scale magnify display size ui percent',
    keyboardShortcuts: 'Keyboard Shortcuts',
    searchSettings: 'Search Settings',
    slashOrK: '/ or ⌘K',
    switchTabs: 'Switch Tabs',
    clearSearchClose: 'Clear Search / Close',
    esc: 'Esc',
    allShortcutsOne: 'All shortcuts, and one-letter keys on or off',
    keyboard: 'Keyboard',
    hotkeysOpeningSettings: 'Hotkeys for opening Settings, searching, switching tabs, cycling theme, and zoom',
    shortcutHotkeyKeyboard: 'shortcut hotkey keyboard cmd ctrl escape search zoom theme',
    thoughtknotSettings: 'ThoughtKnot Settings',
    hostLocal: 'Host & Local',
    mcpReadOnly: 'MCP · Read-Only Secrets',
    close: 'Close',
    closeSettings: 'Close Settings',
    searchSettingsK: 'Search settings… (/ or ⌘K)',
    searchSettingsAcross: 'Search settings across all categories',
    clear: 'Clear',
    settingsCategories: 'Settings categories',
    clearSearch: 'Clear search',
    appearanceChangesApply: 'Appearance changes apply immediately.',
    saveEncryptedSettings: 'Save Encrypted Settings',
    vaultStatusBackup: 'Notes status, backup, sync and version history',
    embeddedSqlcipherVault: 'The encrypted database (SQLCipher 4), encrypted snapshots, sync, and history diffs',
    vaultSqlcipherBackup: 'vault sqlcipher backup snapshot sync refresh history versions database encrypted',
    connectionStatusLive: 'Connection Status & Live Tests',
    connectionTests: 'Connection Tests',
    testOmlxFastmail: 'Test oMLX Fastmail SQLCipher Connections',
    runLiveConnection: 'Run live connection checks against configured endpoints',
    testConnectionOmlx: 'test connection omlx fastmail sqlcipher health check endpoint status',
    sealingSettings: 'Sealing settings…',
    unsavedChangesThoughtknot: 'Unsaved changes to thoughtknot.json / secrets.sealed.json.',
    allHostSettings: 'All host settings saved. Appearance changes apply immediately.',
    noSettingsMatch:
      'No settings match "{query}". Try theme, font, zoom, backup, sqlcipher, fastmail, omlx, tls, or passkey.',
    lookThoughtknotWindow: 'Look for the ThoughtKnot window on your Mac and paste the new key there.',
    noAnswerFrom: 'No answer from ThoughtKnot. Check the key status and try again.',
    keyNotChanged: 'Key not changed: {what}',
    waitingYourMac: 'Waiting for your Mac…',
    changeKey: 'Change key',
    addKey: 'Add key',
    configured: 'Configured ✓',
    notSet: 'Not set',
    fastmailApiToken: 'Fastmail API Token',
    signRequiredHost: 'Sign In Required for Host Settings',
    workspacePreferences: 'Preferences',
    doubleClickStep: 'Double-click to step into nested containers',
    managedHost: 'Managed on host',
    on: 'On',
    off: 'Off',
    signEditHost: 'Sign In to Edit Host Settings',
    workspace: 'General',
    vaultRootFolder: 'Folder of your notes, and opening a note in a note',
    workspaceRootFolder: 'Where your notes are kept, and what a double-click does',
    vaultRootFolder2: 'vault root folder workspace general step in double click nested container',
    vaultStatus: 'Notes status',
    thoughtknotRunsEmbedded:
      'ThoughtKnot runs on embedded SQLCipher 4 with encrypted dual-tier backups. Open the app (/app) for live Backup, Sync, and Version History controls.',
    embeddedSqlcipherVault2: 'The encrypted database (SQLCipher 4) and its backups',
    vaultSqlcipherBackup2: 'vault sqlcipher backup snapshot sync history database encrypted',
    endpointsConnectors: 'Endpoints & Connectors',
    signViewEdit: 'Sign in to view or edit SQLCipher, oMLX Vision, Fastmail JMAP, and Tier 1 skip markers.',
    sqlcipherOmlxFastmail: 'SQLCipher oMLX Fastmail Endpoints',
    connectorUrlsFastmail: 'Connector URLs, Fastmail mailbox, and Tier 1 skip markers',
    sqlcipherOmlxFastmail2: 'sqlcipher omlx fastmail jmap endpoint url mailbox tier1 skip markers',
    configuredEndpointsRead: 'Configured Endpoints (Read-Only)',
    omlxVisionUrl: 'oMLX Vision URL',
    fastmailMailbox: 'Fastmail Mailbox',
    database: 'Database',
    embeddedSqlcipher: 'Embedded SQLCipher 4',
    endpointEditingHost: 'Endpoint editing is host-only. Use the live Test buttons below to check connectivity.',
    endpoints: 'Endpoints',
    omlxVisionFastmail: 'oMLX Vision Fastmail SQLCipher Endpoints',
    readOnlyEndpoint: 'Read-only endpoint summary for connectors',
    sqlcipherOmlxFastmail3: 'sqlcipher omlx fastmail jmap endpoint url mailbox startup wait tier1 markers',
    privacyBoundary: 'Privacy Boundary',
    hostOnlySecrets: 'Host-Only Secrets Privacy Boundary',
    encryptedConnectorSecrets: 'Encrypted connector secrets and passkeys never cross MCP',
    securitySecretMcp: 'security secret mcp boundary privacy keychain sealed host only',
    secretsStatus: 'Security & Secrets Status',
    secretsStatusReadOnly: 'Security & Secrets Status (Read-Only)',
    secretsVaultSecrets: 'Secrets Vault (secrets.sealed.json)',
    lockedKeychainUnavailable: 'Locked (Keychain unavailable)',
    sealedAesGcm: 'Sealed (AES-256-GCM)',
    ready: 'Ready',
    localHttpsTls: 'Local HTTPS (TLS)',
    configured2: 'Configured 🔒',
    httpLoopbackUnconfigured: 'HTTP Loopback / Unconfigured',
    sqlcipherBearerToken: 'SQLCipher Bearer Token',
    omlxLocalApi2: 'oMLX Local API Key',
    localOptional: 'Local / Optional',
    passkeysWebauthn: 'Passkeys (WebAuthn)',
    hostOnlyOpen: 'Host-only (open local host)',
    signManageSecrets: 'Sign In to Manage Secrets & Passkeys',
    encryptedAppSecrets: 'Encrypted App Secrets',
    tlsSecretsVault: 'TLS Secrets Vault Fastmail SQLCipher oMLX Keychain Passkeys Status',
    readOnlyConfigured: 'Read-only configured and locked indicators for secrets.sealed.json, TLS, and passkeys',
    tlsHttpsCertificate:
      'tls https certificate secret sealed keychain fastmail sqlcipher omlx passkey webauthn locked configured',
    signEditHost2: 'Sign in to edit host-backed settings.',
    appearanceSavesLocally: 'Appearance saves locally; secrets are read-only over MCP.',
    workspaceInteraction: 'Folder and interaction',
    vaultRootFolder3: 'Folder of your notes',
    pathWhereYour: 'Where the encrypted files of your notes are on this computer.',
    localDirectoryThoughtknot: 'Folder on this computer with your notes',
    vaultRootFolder4: 'vault root folder path directory workspace general',
    interaction: 'Interaction',
    stepinondoubleclickNavigationBehavior: 'stepInOnDoubleClick navigation behavior',
    doubleClickStep2: 'double click step in nested container navigation general interaction',
    storageBackend: 'Storage Backend',
    nonSecretSettings:
      'Non-secret settings save to thoughtknot.json. Use /app for Backup, Sync, and Version History controls.',
    vaultStatusBackup2: 'Notes status, backup and sync (SQLCipher)',
    embeddedSqlcipherBackend: 'Embedded SQLCipher 4 backend and dual-tier backups',
    vaultSqlcipherBackup3: 'vault sqlcipher backup snapshot sync refresh history database encrypted',
    databaseLocalAi: 'Database & Local AI Endpoints',
    sqlcipherDaemonUrl: 'SQLCipher Daemon URL',
    legacyRemoteHttp:
      'Legacy remote HTTP daemon URL for live Mission stores (embedded SQLCipher 4 runs automatically when cleared).',
    testSqlcipherConnection: 'Test SQLCipher Connection',
    databaseLocalAi2: 'Database & Local AI',
    legacyRemoteEndpoint: 'Legacy remote endpoint and Test SQLCipher Connection check',
    sqlcipherDaemonUrl2: 'sqlcipher daemon url database encrypted port 8788 test connection',
    embeddedSqlcipherActive: 'Embedded SQLCipher 4 (active locally)',
    encryptedLocalSqlcipher: 'Encrypted local SQLCipher 4 runs automatically inside ThoughtKnot.',
    databaseEmbeddedSqlcipher: 'Database Embedded SQLCipher 4 (active locally)',
    localEncryptedDatabase: 'Local encrypted database runs automatically inside ThoughtKnot',
    sqlcipherDatabaseEmbedded: 'sqlcipher database embedded local encrypted',
    localOmlxVision: 'Local oMLX Vision URL',
    omlxStartupWait: 'oMLX Startup Wait (seconds)',
    waitUpMany: 'Wait up to this many seconds if oMLX is starting or loading a model.',
    testOmlxConnection: 'Test oMLX Connection',
    localOmlxVision2: 'Local oMLX Vision URL & Startup Wait',
    localVisionOcr: 'Local vision OCR endpoint, startup timeout, and Test oMLX Connection button',
    omlxVisionOcr2: 'omlx vision ocr ai local url startup wait timeout test connection',
    fastmailReferencesCapture: 'Fastmail References Capture',
    fastmailMailboxLabel: 'Fastmail Mailbox / Label',
    fastmailJmapSession: 'Fastmail JMAP Session URL',
    testFastmailConnection: 'Test Fastmail Connection',
    fastmailCapture: 'Fastmail Capture',
    fastmailMailboxLabel2: 'Fastmail Mailbox / Label & JMAP Session URL',
    fastmailReferencesIntake: 'Fastmail references intake mailbox, JMAP URL, and Test Fastmail Connection button',
    fastmailJmapEmail2: 'fastmail jmap email mailbox label references capture test connection',
    extraTierSkip: 'Extra Tier 1 Skip Markers (comma-separated)',
    eGFamily: 'e.g. family trust, clinic',
    messagesMatchingTier: 'Messages matching Tier 1 markers are skipped when pulling into Tier 2 research/.',
    extraTierSkip2: 'Extra Tier 1 Skip Markers',
    commaSeparatedKeywords: 'Comma-separated keywords skipped during Tier 2 intake',
    tierPrivateSkip: 'tier1 private skip markers filter fastmail privacy',
    existingSecretsSealed:
      'Existing secrets.sealed.json is locked (master key unavailable in Keychain). Saving a new secret requires Keychain access.',
    transportStatus: 'Transport Status',
    httpsActive: 'HTTPS Active 🔒',
    httpLoopback: 'HTTP Loopback',
    tlsCertificatePath: 'TLS Certificate Path (.pem)',
    tlsPrivateKey: 'TLS Private Key Path (.pem, mode 0600)',
    runNpmRun:
      'Run "npm run tls-init --workspace packages/thoughtknot" to generate a local certificate, then restart ThoughtKnot.',
    privateNotes: 'Private notes',
    privateAbout: 'Locked with a passphrase that only you know. No assistant can read them.',
    privateSetUp: 'Set up Private',
    privateWords: 'private vault lock passphrase recovery key set up start',
    saveFirst: 'Save your changes first.',
    localHttpsTls2: 'Local HTTPS (TLS) Certificate & Private Key',
    transportStatusPem: 'Transport status, PEM certificate path, and private key path',
    tlsHttpsSsl: 'tls https ssl certificate pem key loopback security transport',
    encryptedAppSecrets2: 'Encrypted App Secrets (AES-256-GCM · Keychain Master Key)',
    allConnectorSecrets:
      'All connector secrets are sealed in secrets.sealed.json with one master key in macOS Keychain — separate from Tier 1 private/ and never sent to AI or MCP tools.',
    customSecret: 'Custom Secret: {key}',
    replace: 'Replace {key}…',
    customSecretSealed: 'custom secret {key} sealed keychain rotate clear',
    willClearSave: 'Will clear on save',
    undo: 'Undo',
    pasteNewValue: 'Paste a new value to replace it, or leave blank to keep it',
    sealedSecretsSealed: 'Sealed in secrets.sealed.json via AES-256-GCM with Keychain master key',
    addCustomSecret: 'Add custom secret name (e.g. bankFeedKey)',
    customSecretName: 'Custom secret name',
    secretValueSealed: 'Secret value (sealed on save)',
    customSecretValue: 'Custom secret value',
    addCustomSecret2: 'Add Custom Secret',
    sealAdditionalNamed: 'Seal an additional named secret in secrets.sealed.json',
    customSecretAdd: 'custom secret add new sealed keychain password api key',
    passkeysWebauthnPassword: 'Passkeys (WebAuthn · 1Password, iCloud Keychain & Hardware Keys)',
    passkeys: 'Passkeys',
    registerRenameRemove: 'Register, rename, or remove WebAuthn passkeys for sign-in',
    passkeyWebauthnLogin: 'passkey webauthn login sign in 1password icloud keychain hardware key auth',
    passkeyManagerUnavailable: 'Passkey manager unavailable in this browser.',
    savedAppSettings: 'Saved App Settings and sealed secrets (secrets.sealed.json).',
    saveFailed: 'Save failed: {what}',
    loadingHostSettings: 'Loading host settings…',
    signEditWorkspace:
      'Sign in to edit the folder of your notes, connector endpoints, TLS keys, secrets, and passkeys.',
    unableLoadHost: 'Unable to load host settings: {msg}',
  });

  const PREFS_KEY = 'tk-studio:ui-prefs';

  const TABS = Object.freeze([
    {
      id: 'appearance',
      get label() {
        return say('appearance');
      },
      icon: '🎨',
    },
    {
      id: 'language',
      get label() {
        return say('languageRegion');
      },
      icon: '🌐',
    },
    {
      id: 'general',
      get label() {
        return say('generalWorkspace');
      },
      icon: '⚙️',
    },
    {
      id: 'vault',
      get label() {
        return say('vaultBackupSync');
      },
      icon: '🗄️',
    },
    {
      id: 'connectors',
      get label() {
        return say('connectorsEndpoints');
      },
      icon: '🔌',
    },
    {
      id: 'security',
      get label() {
        return say('securitySecrets');
      },
      icon: '🔒',
    },
  ]);

  /** The mailbox's own name in Fastmail, so it reads the same in every language. */
  // eslint-disable-next-line thoughtknot/words-in-a-list -- the name of a mailbox
  const DEFAULT_MAILBOX = 'References';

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
      get label() {
        return say('fastmailReadOnly');
      },
      get placeholder() {
        return say('pasteNewFastmail');
      },
      get keywords() {
        return say('fastmailJmapEmail');
      },
    },
    {
      key: 'sqlcipherToken',
      get label() {
        return say('sqlcipherDaemonBearer');
      },
      get placeholder() {
        return say('pasteNewSqlcipher');
      },
      get keywords() {
        return say('sqlcipherDatabaseDaemon');
      },
    },
    {
      key: 'omlxApiKey',
      get label() {
        return say('omlxLocalApi');
      },
      get placeholder() {
        return say('pasteLocalOmlx');
      },
      get keywords() {
        return say('omlxVisionOcr');
      },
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
    const cancelBtn = mk(doc, 'button', 'tk-settings-btn', say('cancel'));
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
          isStartupAware && maxSec > 0 ? say('waitingOmlxStartup', { sec, maxSec }) : say('testingS', { sec });
      };
      tick();
      const timer = setInterval(tick, 1000);

      try {
        const res = await api('/api/host/settings/test-connection', {
          method: 'POST',
          body: { connector, ...payload },
          signal: ctrl.signal,
        });
        const msg = res?.message || (res?.ok ? say('connected') : say('connectionTestFailed'));
        statusEl.textContent = msg;
        if (res?.ok) statusEl.className = 'conn-test-status is-ok';
        else if (res?.state === 'not_configured' || res?.state === 'cancelled') {
          statusEl.className = 'conn-test-status is-warn';
        } else {
          statusEl.className = 'conn-test-status is-err';
        }
      } catch (err) {
        if (err?.name === 'AbortError') {
          statusEl.textContent = say('connectionTestCancelled');
          statusEl.className = 'conn-test-status is-warn';
        } else {
          statusEl.textContent = say('testFailed', { what: err?.message || err });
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

    const lost = mk(doc, 'p', 'tk-settings-hint tk-look-lost', say('lookNotKept'));
    lost.setAttribute('role', 'status');
    lost.hidden = uiPrefs.isKept?.() !== false;

    const modeCard = mk(doc, 'div', 'tk-settings-card');
    modeCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('appearanceModeT')));
    const modeRow = mk(doc, 'div', 'tk-settings-chips');
    for (const [m, lbl] of [
      ['auto', say('auto')],
      ['light', say('light')],
      ['dark', say('dark')],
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
    modeCard.append(modeRow, mk(doc, 'span', 'tk-settings-hint', say('followsSystemColor')));
    tagSearchable(modeCard, {
      tabId: 'appearance',
      section: say('themeMode'),
      label: say('appearanceModeAuto'),
      hint: say('switchBetweenAuto'),
      keywords: say('themeModeDark'),
    });
    hostEl.append(lost, modeCard);

    const access = window.__TK_ACCESS__?.settingsCards(uiPrefs, () => renderAppearanceSection(doc, hostEl));
    if (access) {
      tagSearchable(access.text, {
        tabId: 'appearance',
        section: say('accessibility'),
        label: say('textSize'),
        hint: say('makeWordsSmaller'),
        keywords: say('fontLargerBigger'),
      });
      tagSearchable(access.corners, {
        tabId: 'appearance',
        section: say('themeMode'),
        label: say('corners'),
        hint: say('squareSlightlyRounded'),
        keywords: say('cornerRoundRounded'),
      });
      tagSearchable(access.letters, {
        tabId: 'appearance',
        section: say('themeMode'),
        label: say('lettering'),
        hint: say('arbuxDevice'),
        keywords: say('fontTypefaceLetters'),
      });
      tagSearchable(access.signs, {
        tabId: 'appearance',
        section: say('themeMode'),
        label: say('icons'),
        hint: say('plainColourEmoji'),
        keywords: say('iconEmojiPicture'),
      });
      tagSearchable(access.access, {
        tabId: 'appearance',
        section: say('accessibility'),
        label: say('accessibilityView'),
        hint: say('strongerContrastFocus'),
        keywords: say('wcagYContrast'),
      });
      hostEl.append(access.text, access.corners, access.letters, access.signs, access.access);
    }
    const less = window.__TK_LESS__?.settingsCard(() => renderAppearanceSection(doc, hostEl));
    if (less) {
      tagSearchable(less, {
        tabId: 'appearance',
        section: say('accessibility'),
        label: say('lessScreen'),
        hint: say('oneNextStep'),
        keywords: say('focusCalmQuiet'),
      });
      hostEl.append(less);
    }
    const remind = window.__TK_REMINDERS__?.settingsCard();
    if (remind) {
      tagSearchable(remind, {
        tabId: 'appearance',
        section: say('reminders'),
        label: say('remindersQuietTime'),
        hint: say('turnRemindersSet'),
        keywords: say('notifyNotificationAlert'),
      });
      hostEl.append(remind);
    }
    const steps = window.__TK_RESEARCH__?.settingsCard();
    if (steps) {
      tagSearchable(steps, {
        tabId: 'appearance',
        section: say('research'),
        label: say('researchSteps'),
        hint: say('offerSteps'),
        keywords: say('hypothesisThesis'),
      });
      hostEl.append(steps);
    }
    const help = window.__TK_HELP__?.settingsCard();
    if (help) {
      tagSearchable(help, {
        tabId: 'appearance',
        section: say('help'),
        label: say('helpWelcome'),
        hint: say('openHelpShow'),
        keywords: say('howGuideTour'),
      });
      hostEl.append(help);
    }
    const problems = window.__TK_PROBLEMS__?.settingsCard?.();
    if (problems) {
      tagSearchable(problems, {
        tabId: 'appearance',
        section: say('help'),
        label: say('checkMyApp'),
        hint: say('testEverythingWorks'),
        keywords: say('healthTestStatus'),
      });
      hostEl.append(problems);
    }

    const pairsCard = mk(doc, 'div', 'tk-settings-card');
    pairsCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('quickThemePairs')));
    const pairRow = mk(doc, 'div', 'tk-settings-chips');
    for (const [lbl, l, d] of [
      [say('blueCockpit'), 'blue-white', 'midnight-slate'],
      [say('reading'), 'soft-paper', 'near-black'],
      [say('warmFocus'), 'warm-linen', 'deep-forest'],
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
      section: say('themeMode'),
      label: say('quickThemePairs'),
      hint: say('blueCockpitReading'),
      keywords: say('themePairPalette'),
    });
    hostEl.appendChild(pairsCard);

    const slotsCard = mk(doc, 'div', 'tk-settings-card');
    slotsCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('lightDarkTheme')));
    slotsCard.appendChild(mk(doc, 'span', 'tk-settings-label', say('lightSlot')));
    const lRow = mk(doc, 'div', 'tk-settings-chips');
    for (const [id, lbl] of [
      ['blue-white', say('blueWhite')],
      ['soft-paper', say('softPaper')],
      ['warm-linen', say('warmLinen')],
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
    slotsCard.appendChild(mk(doc, 'span', 'tk-settings-label', say('darkSlot')));
    const dRow = mk(doc, 'div', 'tk-settings-chips');
    for (const [id, lbl] of [
      ['midnight-slate', say('midnightSlate')],
      ['near-black', say('nearBlack')],
      ['deep-forest', say('deepForest')],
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
      section: say('themeMode'),
      label: say('lightDarkTheme'),
      hint: say('blueWhiteSoft'),
      keywords: say('themeSlotLight'),
    });
    hostEl.appendChild(slotsCard);

    const typoCard = mk(doc, 'div', 'tk-settings-card');
    typoCard.appendChild(
      mk(doc, 'h3', 'tk-settings-card-title', side === 'light' ? say('typographyLight') : say('typographyDark')),
    );
    const preRow = mk(doc, 'div', 'tk-settings-chips');
    for (const pid of Object.keys(TYPO_PRESETS)) {
      const b = mk(doc, 'button', 'tk-settings-chip', say(pid));
      b.type = 'button';
      b.onclick = () => {
        uiPrefs.applyPreset(pid, side);
        renderAppearanceSection(doc, hostEl);
      };
      preRow.appendChild(b);
    }
    typoCard.appendChild(preRow);

    const knobs = [
      [say('bodySize'), cap + 'FontSize', [12, 13, 14, 15], 'px'],
      [say('bodyWeight'), cap + 'FontWeight', [350, 400, 450, 500], ''],
      [say('headingWeight'), cap + 'HeadWeight', [500, 600, 700, 800], ''],
      [say('smallSize'), cap + 'SmallSize', [10, 11, 12, 13], 'px'],
      [say('smallWeight'), cap + 'SmallWeight', [400, 500, 600, 700], ''],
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
    const resetBtn = mk(doc, 'button', 'tk-settings-chip', say('resetDisplayDefaults'));
    resetBtn.type = 'button';
    resetBtn.onclick = () => {
      uiPrefs.resetDefaults();
      renderAppearanceSection(doc, hostEl);
    };
    typoCard.appendChild(resetBtn);
    tagSearchable(typoCard, {
      tabId: 'appearance',
      section: say('typography'),
      label: say('typographyPresetsWeights'),
      hint: say('bodySizeBody'),
      keywords: say('fontTypographySize'),
    });
    hostEl.appendChild(typoCard);

    const zoomCard = mk(doc, 'div', 'tk-settings-card');
    zoomCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('uiZoom')));
    const zoomRow = mk(doc, 'div', 'tk-settings-zoom-row');
    const zoomOut = mk(doc, 'button', 'tk-settings-btn', '−');
    zoomOut.type = 'button';
    zoomOut.setAttribute('aria-label', say('decreaseUiZoom'));
    const zoomRange = mk(doc, 'input');
    zoomRange.type = 'range';
    zoomRange.min = '50';
    zoomRange.max = '150';
    zoomRange.step = '10';
    zoomRange.value = String(Math.round((prefs.uiZoom || 1) * 100));
    zoomRange.setAttribute('aria-label', say('uiZoomPercentage'));
    const zoomIn = mk(doc, 'button', 'tk-settings-btn', '+');
    zoomIn.type = 'button';
    zoomIn.setAttribute('aria-label', say('increaseUiZoom'));
    const zoomVal = mk(doc, 'span', 'tk-settings-badge', `${Math.round((prefs.uiZoom || 1) * 100)}%`);
    const zoomReset = mk(doc, 'button', 'tk-settings-chip', say('reset'));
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
    zoomCard.append(zoomRow, mk(doc, 'span', 'tk-settings-hint', say('alsoControlledFrom')));
    tagSearchable(zoomCard, {
      tabId: 'appearance',
      section: say('scaleZoom'),
      label: say('uiZoom'),
      hint: say('adjustInterfaceScaling'),
      keywords: say('zoomScaleMagnify'),
    });
    hostEl.appendChild(zoomCard);
  }

  function buildShortcutsCard(doc) {
    const card = mk(doc, 'div', 'tk-settings-card');
    card.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('keyboardShortcuts')));
    const grid = mk(doc, 'div', 'tk-settings-shortcuts');
    for (const [label, keys] of [
      [say('searchSettings'), say('slashOrK')],
      [say('switchTabs'), '← ↑ → ↓'],
      [say('clearSearchClose'), say('esc')],
    ]) {
      const item = mk(doc, 'div', 'tk-settings-shortcut-item');
      item.append(mk(doc, 'span', '', label), mk(doc, 'kbd', '', keys));
      grid.appendChild(item);
    }
    card.appendChild(grid);
    if (window.__TK_ALL_SHORTCUTS__) {
      const all = mk(doc, 'button', 'mm-icon-btn', say('allShortcutsOne'));
      all.type = 'button';
      all.onclick = () => window.__TK_ALL_SHORTCUTS__();
      card.appendChild(all);
    }
    tagSearchable(card, {
      tabId: 'general',
      section: say('keyboard'),
      label: say('keyboardShortcuts'),
      hint: say('hotkeysOpeningSettings'),
      keywords: say('shortcutHotkeyKeyboard'),
    });
    return card;
  }

  function createSettingsDialog({
    dialog,
    openTrigger = null,
    titleText = say('thoughtknotSettings'),
    hostApi = null,
    setStatus = () => {},
    existingNodes = null,
    getReadOnlyStatus = () => null,
    onSignInRequest = null,
    changeFastmailKey = null,
    getPrivateSetup = () => null,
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
    const modeBadge = mk(doc, 'span', 'tk-settings-badge', hostApi ? say('hostLocal') : say('mcpReadOnly'));
    titleWrap.append(titleEl, modeBadge);

    const closeTopBtn = mk(doc, 'button', 'tk-settings-btn', `✕ ${say('close')}`);
    closeTopBtn.type = 'button';
    closeTopBtn.setAttribute('aria-label', say('closeSettings'));
    headRow.append(titleWrap, closeTopBtn);

    const searchWrap = mk(doc, 'div', 'tk-settings-search-wrap');
    const searchIcon = mk(doc, 'span', 'tk-settings-search-icon', '🔍');
    searchIcon.setAttribute('aria-hidden', 'true');
    const searchInput = mk(doc, 'input', 'tk-settings-search');
    searchInput.type = 'search';
    searchInput.placeholder = say('searchSettingsK');
    searchInput.setAttribute('aria-label', say('searchSettingsAcross'));
    const searchClearBtn = mk(doc, 'button', 'tk-settings-btn tk-settings-search-clear', say('clear'));
    searchClearBtn.type = 'button';
    searchClearBtn.hidden = true;
    searchWrap.append(searchIcon, searchInput, searchClearBtn);
    head.append(headRow, searchWrap);

    const body = mk(doc, 'div', 'tk-settings-body');
    const rail = mk(doc, 'div', 'tk-settings-rail');
    rail.setAttribute('role', 'tablist');
    rail.setAttribute('data-tk-menu', '');
    rail.setAttribute('aria-label', say('settingsCategories'));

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
    const emptyClear = mk(doc, 'button', 'tk-settings-btn', say('clearSearch'));
    emptyClear.type = 'button';
    emptyState.append(emptyMsg, emptyClear);
    panelsWrap.appendChild(emptyState);

    body.append(rail, panelsWrap);

    // Sticky footer (save feedback for host-backed settings)
    const foot = mk(doc, 'div', 'tk-settings-foot');
    const footStatus = mk(doc, 'span', 'tk-settings-foot-status', say('appearanceChangesApply'));
    footStatus.setAttribute('role', 'status');
    footStatus.setAttribute('aria-live', 'polite');
    const footActions = mk(doc, 'div', 'tk-settings-foot-actions');
    const closeFootBtn = mk(doc, 'button', 'tk-settings-btn', say('close'));
    closeFootBtn.type = 'button';
    const saveBtn = mk(doc, 'button', 'tk-settings-btn is-primary', say('saveEncryptedSettings'));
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
    const version = window.__TK_VERSION__?.card(doc);
    if (version) {
      tagSearchable(version, { tabId: 'general', section: say('help'), ...window.__TK_VERSION__.words() });
      tabPanels.get('general').append(version);
    }
    tabPanels.get('general').append(generalHost, buildShortcutsCard(doc));

    const vaultHost = mk(doc, 'div', 'tk-settings-panel');
    if (existingNodes?.systemSection) {
      tagSearchable(existingNodes.systemSection, {
        tabId: 'vault',
        section: say('vaultBackupSync'),
        label: say('vaultStatusBackup'),
        hint: say('embeddedSqlcipherVault'),
        keywords: say('vaultSqlcipherBackup'),
      });
      vaultHost.appendChild(existingNodes.systemSection);
    }
    const vaultHostCard = mk(doc, 'div', 'tk-settings-panel');
    vaultHost.appendChild(vaultHostCard);
    tabPanels.get('vault').appendChild(vaultHost);

    const connectorsHost = mk(doc, 'div', 'tk-settings-panel');
    const connectorsMcpCard = mk(doc, 'div', 'tk-settings-card');
    if (existingNodes?.connList) {
      connectorsMcpCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('connectionStatusLive')));
      connectorsMcpCard.appendChild(existingNodes.connList);
      connectorsMcpCard.hidden = false;
      tagSearchable(connectorsMcpCard, {
        tabId: 'connectors',
        section: say('connectionTests'),
        label: say('testOmlxFastmail'),
        hint: say('runLiveConnection'),
        keywords: say('testConnectionOmlx'),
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
      if (isSaving) setFootStatus(say('sealingSettings'));
      else if (isDirty) setFootStatus(say('unsavedChangesThoughtknot'), 'dirty');
      else setFootStatus(say('allHostSettings'), 'ok');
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
        emptyMsg.textContent = say('noSettingsMatch', { query: q.trim() });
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
      show(true, say('lookThoughtknotWindow'), '');
      try {
        const res = await changeFastmailKey();
        const message = res?.message || say('noAnswerFrom');
        show(false, message, res?.ok ? 'is-ok' : 'is-warn');
      } catch (err) {
        show(false, say('keyNotChanged', { what: err?.message || err }), 'is-warn');
      }
    }

    function paintKeyChange(node) {
      const btn = node.querySelector('button');
      const note = node.querySelector('.tk-key-change-status');
      const configured = Boolean(getReadOnlyStatus()?.fastmailConfigured);
      btn.textContent = keyChange.busy ? say('waitingYourMac') : configured ? say('changeKey') : say('addKey');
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
        mk(
          doc,
          'span',
          `tk-settings-badge${configured ? ' is-ok' : ''}`,
          configured ? say('configured') : say('notSet'),
        ),
        btn,
      );
      row.append(mk(doc, 'span', 'tk-settings-label', say('fastmailApiToken')), right);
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
      modeBadge.textContent = hostAuthNeeded ? say('signRequiredHost') : say('mcpReadOnly');

      // General & Workspace (read-only)
      generalHost.textContent = '';
      const genCard = mk(doc, 'div', 'tk-settings-card');
      genCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('workspacePreferences')));
      const stepRow = mk(doc, 'div', 'tk-settings-row');
      stepRow.appendChild(mk(doc, 'span', 'tk-settings-label', say('doubleClickStep')));
      const stepVal =
        ro.stepInOnDoubleClick === undefined ? say('managedHost') : ro.stepInOnDoubleClick ? say('on') : say('off');
      stepRow.appendChild(mk(doc, 'span', 'tk-settings-badge', stepVal));
      genCard.append(
        stepRow,
        mk(
          doc,
          'span',
          'tk-settings-hint',
          reasonText ||
            'The folder of your notes and interaction settings are edited on the local ThoughtKnot host (127.0.0.1:8787 → Settings).',
        ),
      );
      if (hostAuthNeeded && typeof onSignInRequest === 'function') {
        const signInBtn = mk(doc, 'button', 'tk-settings-btn is-primary', say('signEditHost'));
        signInBtn.type = 'button';
        signInBtn.onclick = () => onSignInRequest();
        genCard.appendChild(signInBtn);
      }
      tagSearchable(genCard, {
        tabId: 'general',
        section: say('workspace'),
        label: say('vaultRootFolder'),
        hint: say('workspaceRootFolder'),
        keywords: say('vaultRootFolder2'),
      });
      generalHost.appendChild(genCard);

      // Vault host status card (only when no existingNodes.systemSection)
      vaultHostCard.textContent = '';
      if (!existingNodes?.systemSection) {
        const vCard = mk(doc, 'div', 'tk-settings-card');
        vCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('vaultStatus')));
        vCard.appendChild(mk(doc, 'p', 'tk-settings-hint', say('thoughtknotRunsEmbedded')));
        tagSearchable(vCard, {
          tabId: 'vault',
          section: say('vaultBackupSync'),
          label: say('vaultStatusBackup'),
          hint: say('embeddedSqlcipherVault2'),
          keywords: say('vaultSqlcipherBackup2'),
        });
        vaultHostCard.appendChild(vCard);
      }

      // Connectors (read-only summary alongside live connList)
      connectorsHost.textContent = '';
      if (!existingNodes?.connList) {
        const cCard = mk(doc, 'div', 'tk-settings-card');
        cCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('endpointsConnectors')));
        cCard.appendChild(mk(doc, 'p', 'tk-settings-hint', reasonText || say('signViewEdit')));
        tagSearchable(cCard, {
          tabId: 'connectors',
          section: say('connectorsEndpoints'),
          label: say('sqlcipherOmlxFastmail'),
          hint: say('connectorUrlsFastmail'),
          keywords: say('sqlcipherOmlxFastmail2'),
        });
        connectorsHost.appendChild(cCard);
      } else {
        const summaryCard = mk(doc, 'div', 'tk-settings-card');
        summaryCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('configuredEndpointsRead')));
        const rows = [
          [say('omlxVisionUrl'), ro.omlxUrl || 'http://127.0.0.1:8080/v1'],
          [say('fastmailMailbox'), ro.fastmailMailbox || DEFAULT_MAILBOX],
          [say('database'), ro.sqlcipherUrl ? ro.sqlcipherUrl : say('embeddedSqlcipher')],
        ];
        for (const [k, v] of rows) {
          const r = mk(doc, 'div', 'tk-settings-row');
          r.append(mk(doc, 'span', 'tk-settings-label', k), mk(doc, 'span', 'tk-settings-hint', String(v)));
          summaryCard.appendChild(r);
        }
        summaryCard.appendChild(mk(doc, 'span', 'tk-settings-hint', say('endpointEditingHost')));
        tagSearchable(summaryCard, {
          tabId: 'connectors',
          section: say('endpoints'),
          label: say('omlxVisionFastmail'),
          hint: say('readOnlyEndpoint'),
          keywords: say('sqlcipherOmlxFastmail3'),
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
        section: say('privacyBoundary'),
        label: say('hostOnlySecrets'),
        hint: say('encryptedConnectorSecrets'),
        keywords: say('securitySecretMcp'),
      });
      securityHost.appendChild(secBanner);

      const secCard = mk(doc, 'div', 'tk-settings-card');
      secCard.appendChild(
        mk(doc, 'h3', 'tk-settings-card-title', canChangeKey ? say('secretsStatus') : say('secretsStatusReadOnly')),
      );
      if (existingNodes?.appMeta) {
        secCard.appendChild(existingNodes.appMeta);
      }
      const statusPairs = [
        [
          say('secretsVaultSecrets'),
          ro.locked ? say('lockedKeychainUnavailable') : ro.hasSealedFile ? say('sealedAesGcm') : say('ready'),
        ],
        [say('localHttpsTls'), ro.tlsConfigured ? say('configured2') : say('httpLoopbackUnconfigured')],
        ...(canChangeKey ? [] : [[say('fastmailApiToken'), ro.fastmailConfigured ? say('configured') : say('notSet')]]),
        [say('sqlcipherBearerToken'), ro.sqlcipherConfigured ? say('configured') : say('notSet')],
        [say('omlxLocalApi2'), ro.omlxConfigured ? say('configured') : say('localOptional')],
        [say('passkeysWebauthn'), say('hostOnlyOpen')],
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
        const signInBtn = mk(doc, 'button', 'tk-settings-btn is-primary', say('signManageSecrets'));
        signInBtn.type = 'button';
        signInBtn.onclick = () => onSignInRequest();
        secCard.appendChild(signInBtn);
      }
      tagSearchable(secCard, {
        tabId: 'security',
        section: say('encryptedAppSecrets'),
        label: say('tlsSecretsVault'),
        hint: say('readOnlyConfigured'),
        keywords: say('tlsHttpsCertificate'),
      });
      securityHost.appendChild(secCard);

      setFootStatus(hostAuthNeeded ? say('signEditHost2') : say('appearanceSavesLocally'));
      if (searchInput.value.trim()) applySearch();
    }

    function renderHostForm(snap) {
      abortActiveTests();
      loadedHostSnap = snap;
      hostAuthNeeded = false;
      modeBadge.textContent = say('hostLocal');
      const cfg = snap.settings || {};
      const secrets = snap.secrets || {};
      const secretInputs = new Map();
      const pendingClears = new Set();

      // General & Workspace
      generalHost.textContent = '';
      const genCard = mk(doc, 'div', 'tk-settings-card');
      genCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('workspaceInteraction')));
      const fVault = buildLabeledInput(doc, {
        id: 'settings-vault-root',
        label: say('vaultRootFolder3'),
        value: cfg.vaultRoot || '',
        placeholder: window.__TK_VERSION__?.isTest() ? '~/.thoughtknot-test/vault' : '~/.thoughtknot/vault',
        hint: say('pathWhereYour'),
      });
      tagSearchable(fVault.wrap, {
        tabId: 'general',
        section: say('workspace'),
        label: say('vaultRootFolder3'),
        hint: say('localDirectoryThoughtknot'),
        keywords: say('vaultRootFolder4'),
      });
      const fStepInWrap = mk(doc, 'label', 'tk-settings-checkbox');
      const fStepIn = mk(doc, 'input');
      fStepIn.type = 'checkbox';
      fStepIn.checked = Boolean(cfg.stepInOnDoubleClick);
      fStepInWrap.append(fStepIn, mk(doc, 'span', 'tk-settings-label', say('doubleClickStep')));
      tagSearchable(fStepInWrap, {
        tabId: 'general',
        section: say('interaction'),
        label: say('doubleClickStep'),
        hint: say('stepinondoubleclickNavigationBehavior'),
        keywords: say('doubleClickStep2'),
      });
      genCard.append(fVault.wrap, fStepInWrap);
      generalHost.appendChild(genCard);

      // Vault status supplement (on / where MCP systemSection isn't present)
      vaultHostCard.textContent = '';
      if (!existingNodes?.systemSection) {
        const vCard = mk(doc, 'div', 'tk-settings-card');
        vCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('vaultStatus')));
        const badgeRow = mk(doc, 'div', 'tk-settings-row');
        badgeRow.appendChild(mk(doc, 'span', 'tk-settings-label', say('storageBackend')));
        badgeRow.appendChild(mk(doc, 'span', 'tk-settings-badge is-ok', say('embeddedSqlcipher')));
        vCard.append(badgeRow, mk(doc, 'span', 'tk-settings-hint', say('nonSecretSettings')));
        tagSearchable(vCard, {
          tabId: 'vault',
          section: say('vaultBackupSync'),
          label: say('vaultStatusBackup2'),
          hint: say('embeddedSqlcipherBackend'),
          keywords: say('vaultSqlcipherBackup3'),
        });
        vaultHostCard.appendChild(vCard);
      }

      // Connectors & Endpoints
      connectorsMcpCard.hidden = true;
      connectorsHost.textContent = '';
      const endCard = mk(doc, 'div', 'tk-settings-card');
      endCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('databaseLocalAi')));
      const remoteSqlCipherUrl = String(cfg.sqlcipherUrl || '').trim();
      const hasRemoteSqlCipher = remoteSqlCipherUrl.length > 0;
      let fSqlUrl = null;
      const sqlBlock = mk(doc, 'div', 'tk-settings-field');
      if (hasRemoteSqlCipher) {
        fSqlUrl = buildLabeledInput(doc, {
          id: 'settings-sqlcipher-url',
          label: say('sqlcipherDaemonUrl'),
          value: remoteSqlCipherUrl,
          placeholder: 'http://127.0.0.1:8788',
          hint: say('legacyRemoteHttp'),
        });
        const testSqlCipher = createConnectionTestControl(doc, {
          api: hostApi,
          activeControllers,
          connector: 'sqlcipher',
          buttonLabel: say('testSqlcipherConnection'),
          getPayload: () => ({
            url: fSqlUrl.inp.value.trim(),
            token: secretInputs.get('sqlcipherToken')?.value.trim() || undefined,
            useSavedSecret: !pendingClears.has('sqlcipherToken'),
          }),
        });
        sqlBlock.append(fSqlUrl.wrap, testSqlCipher);
        tagSearchable(sqlBlock, {
          tabId: 'connectors',
          section: say('databaseLocalAi2'),
          label: say('sqlcipherDaemonUrl'),
          hint: say('legacyRemoteEndpoint'),
          keywords: say('sqlcipherDaemonUrl2'),
        });
      } else {
        const dbRow = mk(doc, 'div', 'tk-settings-row');
        dbRow.append(
          mk(doc, 'span', 'tk-settings-label', say('database')),
          mk(doc, 'span', 'tk-settings-badge is-ok', say('embeddedSqlcipherActive')),
        );
        sqlBlock.append(dbRow, mk(doc, 'span', 'tk-settings-hint', say('encryptedLocalSqlcipher')));
        tagSearchable(sqlBlock, {
          tabId: 'connectors',
          section: say('databaseLocalAi2'),
          label: say('databaseEmbeddedSqlcipher'),
          hint: say('localEncryptedDatabase'),
          keywords: say('sqlcipherDatabaseEmbedded'),
        });
      }

      const fOmlxUrl = buildLabeledInput(doc, {
        id: 'settings-omlx-url',
        label: say('localOmlxVision'),
        value: cfg.omlxUrl || 'http://127.0.0.1:8080/v1',
        placeholder: 'http://127.0.0.1:8080/v1',
      });
      const fOmlxWait = buildLabeledInput(doc, {
        id: 'settings-omlx-wait',
        label: say('omlxStartupWait'),
        value: String(cfg.omlxStartupWaitSec ?? 30),
        type: 'number',
        hint: say('waitUpMany'),
        attrs: { min: 0, max: 120, step: 5 },
      });
      const testOmlx = createConnectionTestControl(doc, {
        api: hostApi,
        activeControllers,
        connector: 'omlx',
        buttonLabel: say('testOmlxConnection'),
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
        section: say('databaseLocalAi2'),
        label: say('localOmlxVision2'),
        hint: say('localVisionOcr'),
        keywords: say('omlxVisionOcr2'),
      });
      endCard.append(sqlBlock, omlxBlock);
      connectorsHost.appendChild(endCard);

      const fmCard = mk(doc, 'div', 'tk-settings-card');
      fmCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('fastmailReferencesCapture')));
      const fMailbox = buildLabeledInput(doc, {
        id: 'settings-fastmail-mailbox',
        label: say('fastmailMailboxLabel'),
        value: cfg.fastmailMailbox || DEFAULT_MAILBOX,
        placeholder: DEFAULT_MAILBOX,
      });
      const fJmapUrl = buildLabeledInput(doc, {
        id: 'settings-fastmail-url',
        label: say('fastmailJmapSession'),
        value: cfg.fastmailSessionUrl || 'https://api.fastmail.com/jmap/session',
        placeholder: 'https://api.fastmail.com/jmap/session',
      });
      const testFastmail = createConnectionTestControl(doc, {
        api: hostApi,
        activeControllers,
        connector: 'fastmail',
        buttonLabel: say('testFastmailConnection'),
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
        section: say('fastmailCapture'),
        label: say('fastmailMailboxLabel2'),
        hint: say('fastmailReferencesIntake'),
        keywords: say('fastmailJmapEmail2'),
      });
      const fMarkers = buildLabeledInput(doc, {
        id: 'settings-tier1-markers',
        label: say('extraTierSkip'),
        value: Array.isArray(cfg.tier1Markers) ? cfg.tier1Markers.join(', ') : '',
        placeholder: say('eGFamily'),
        hint: say('messagesMatchingTier'),
      });
      tagSearchable(fMarkers.wrap, {
        tabId: 'connectors',
        section: say('fastmailCapture'),
        label: say('extraTierSkip2'),
        hint: say('commaSeparatedKeywords'),
        keywords: say('tierPrivateSkip'),
      });
      fmCard.append(fmBlock, fMarkers.wrap);
      connectorsHost.appendChild(fmCard);

      // Security & Secrets
      securityHost.textContent = '';
      if (snap.locked) {
        const lockedCallout = mk(doc, 'div', 'tk-settings-callout is-warn', say('existingSecretsSealed'));
        securityHost.appendChild(lockedCallout);
      }
      // Only until it is done. After that, the button to unlock and lock is in the top bar.
      const setUpPrivate = getPrivateSetup();
      if (setUpPrivate) {
        const card = mk(doc, 'div', 'tk-settings-card');
        card.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('privateNotes')));
        card.appendChild(mk(doc, 'span', 'tk-settings-hint', say('privateAbout')));
        const go = mk(doc, 'button', 'tk-settings-btn', say('privateSetUp'));
        go.type = 'button';
        go.onclick = () => {
          if (isDirty) return void setFootStatus(say('saveFirst'), 'err');
          close();
          setUpPrivate();
        };
        card.appendChild(go);
        tagSearchable(card, {
          tabId: 'security',
          section: say('privateNotes'),
          label: say('privateSetUp'),
          hint: say('privateAbout'),
          keywords: say('privateWords'),
        });
        securityHost.appendChild(card);
      }

      const tlsCard = mk(doc, 'div', 'tk-settings-card');
      tlsCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('localHttpsTls')));
      const tlsRow = mk(doc, 'div', 'tk-settings-row');
      tlsRow.appendChild(mk(doc, 'span', 'tk-settings-label', say('transportStatus')));
      tlsRow.appendChild(
        mk(
          doc,
          'span',
          'tk-settings-badge' + (snap.tlsEnabled ? ' is-ok' : ''),
          snap.tlsEnabled ? say('httpsActive') : say('httpLoopback'),
        ),
      );
      const fTlsCert = buildLabeledInput(doc, {
        id: 'settings-tls-cert',
        label: say('tlsCertificatePath'),
        value: cfg.tlsCertPath || '',
        placeholder: '~/.config/thoughtknot/tls/thoughtknot-cert.pem',
      });
      const fTlsKey = buildLabeledInput(doc, {
        id: 'settings-tls-key',
        label: say('tlsPrivateKey'),
        value: cfg.tlsKeyPath || '',
        placeholder: '~/.config/thoughtknot/tls/thoughtknot-key.pem',
        hint: say('runNpmRun'),
      });
      tlsCard.append(tlsRow, fTlsCert.wrap, fTlsKey.wrap);
      tagSearchable(tlsCard, {
        tabId: 'security',
        section: say('localHttpsTls'),
        label: say('localHttpsTls2'),
        hint: say('transportStatusPem'),
        keywords: say('tlsHttpsSsl'),
      });
      securityHost.appendChild(tlsCard);

      const secSecrets = mk(doc, 'div', 'tk-settings-card');
      secSecrets.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('encryptedAppSecrets2')));
      if (existingNodes?.appMeta) {
        secSecrets.appendChild(existingNodes.appMeta);
      }
      secSecrets.appendChild(mk(doc, 'span', 'tk-settings-hint', say('allConnectorSecrets')));

      const showSqlCipherSecret = hasRemoteSqlCipher || Boolean(secrets.sqlcipherToken?.configured);
      const builtinSecretMeta = SECRET_META.filter((m) => m.key !== 'sqlcipherToken' || showSqlCipherSecret);
      const extraKeys = Object.keys(secrets).filter((k) => !SECRET_META.some((m) => m.key === k));
      const allSecretRows = [
        ...builtinSecretMeta,
        ...extraKeys.map((key) => ({
          key,
          label: say('customSecret', { key }),
          placeholder: say('replace', { key }),
          keywords: say('customSecretSealed', { key }),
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
          info.configured ? say('configured') : say('notSet'),
        );
        rightWrap.appendChild(badge);
        if (info.configured) {
          const clearBtn = mk(doc, 'button', 'tk-settings-chip', say('clear'));
          clearBtn.type = 'button';
          clearBtn.onclick = () => {
            if (pendingClears.has(meta.key)) {
              pendingClears.delete(meta.key);
              badge.textContent = say('configured');
              badge.className = 'tk-settings-badge is-ok';
              clearBtn.textContent = say('clear');
            } else {
              pendingClears.add(meta.key);
              badge.textContent = say('willClearSave');
              badge.className = 'tk-settings-badge is-warn';
              clearBtn.textContent = say('undo');
            }
            markDirty(true);
          };
          rightWrap.appendChild(clearBtn);
        }
        headRowS.appendChild(rightWrap);
        const inp = mk(doc, 'input');
        inp.type = 'password';
        inp.autocomplete = 'new-password';
        inp.placeholder = info.configured ? say('pasteNewValue') : meta.placeholder;
        inp.setAttribute('aria-label', meta.label);
        inp.addEventListener('input', () => markDirty(true));
        secretInputs.set(meta.key, inp);
        row.append(headRowS, inp);
        tagSearchable(row, {
          tabId: 'security',
          section: say('encryptedAppSecrets'),
          label: meta.label,
          hint: say('sealedSecretsSealed'),
          keywords: meta.keywords,
        });
        secSecrets.appendChild(row);
      }

      const customWrap = mk(doc, 'div', 'tk-settings-custom-secret');
      const customName = mk(doc, 'input');
      customName.type = 'text';
      customName.placeholder = say('addCustomSecret');
      customName.setAttribute('aria-label', say('customSecretName'));
      const customVal = mk(doc, 'input');
      customVal.type = 'password';
      customVal.autocomplete = 'new-password';
      customVal.placeholder = say('secretValueSealed');
      customVal.setAttribute('aria-label', say('customSecretValue'));
      customName.addEventListener('input', () => markDirty(true));
      customVal.addEventListener('input', () => markDirty(true));
      customWrap.append(customName, customVal);
      tagSearchable(customWrap, {
        tabId: 'security',
        section: say('encryptedAppSecrets'),
        label: say('addCustomSecret2'),
        hint: say('sealAdditionalNamed'),
        keywords: say('customSecretAdd'),
      });
      secSecrets.appendChild(customWrap);
      securityHost.appendChild(secSecrets);

      const pkCard = mk(doc, 'div', 'tk-settings-card');
      pkCard.appendChild(mk(doc, 'h3', 'tk-settings-card-title', say('passkeysWebauthnPassword')));
      const passkeysHost = mk(doc, 'div', 'passkeys-host');
      pkCard.appendChild(passkeysHost);
      tagSearchable(pkCard, {
        tabId: 'security',
        section: say('passkeys'),
        label: say('passkeysWebauthn'),
        hint: say('registerRenameRemove'),
        keywords: say('passkeyWebauthnLogin'),
      });
      securityHost.appendChild(pkCard);
      if (window.__TK_PASSKEYS__?.mountPasskeyManager) {
        void window.__TK_PASSKEYS__.mountPasskeyManager(passkeysHost, { apiCall: hostApi, onStatus: setStatus });
      } else {
        passkeysHost.appendChild(mk(doc, 'p', 'tk-settings-hint', say('passkeyManagerUnavailable')));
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
      setFootStatus(say('allHostSettings'));
      if (searchInput.value.trim()) applySearch();
    }

    async function saveHostSettings() {
      if (!hostApi || !hostFormState || isSaving) return;
      const st = hostFormState;
      isSaving = true;
      saveBtn.disabled = true;
      setFootStatus(say('sealingSettings'));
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
          fastmailMailbox: st.fMailbox.inp.value.trim() || DEFAULT_MAILBOX,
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
        setFootStatus(say('savedAppSettings'), 'ok');
        setStatus(say('savedAppSettings'));
      } catch (err) {
        isSaving = false;
        saveBtn.disabled = false;
        setFootStatus(say('saveFailed', { what: err?.message || err }), 'err');
      }
    }

    async function loadHostSettings() {
      if (!hostApi) {
        renderReadOnlyHostTabs();
        return;
      }
      setFootStatus(say('loadingHostSettings'));
      try {
        const snap = await hostApi('/api/host/settings', { skipAuthPrompt: true });
        renderHostForm(snap);
      } catch (err) {
        const msg = String(err?.message || err || '');
        if (/403|sign in|auth|session/i.test(msg)) {
          hostAuthNeeded = true;
          renderReadOnlyHostTabs(say('signEditWorkspace'));
        } else {
          renderReadOnlyHostTabs(say('unableLoadHost', { msg }));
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
      const [on, back] =
        document.documentElement?.dir === 'rtl' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
      if (ev.key === 'ArrowDown' || ev.key === on) nextIdx = (idx + 1) % TABS.length;
      else if (ev.key === 'ArrowUp' || ev.key === back) nextIdx = (idx - 1 + TABS.length) % TABS.length;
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
