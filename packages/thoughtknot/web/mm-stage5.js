// Stage 5 Widgets: Finance Flight Strip (Summary / Monthly / Breakdown) + Spend Bar Chart SVG,
// Contracts & People Rollups, and Backup & Exit Resilience Simulator.
// Strictly data-driven (zero hardcoded personal numbers); zero innerHTML.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmStage5', {
    spendCashflowTrajectory: '📊 Spend & Cashflow Trajectory',
    monthOngoingBaseline: '12-month ongoing baseline + one-off commitments (computed from encrypted stores)',
    summary: 'Summary',
    moChart: '12-Mo Chart',
    itemised: 'Itemised',
    ongoing: 'Ongoing',
    oneOff: 'One-Off',
    spendCashflowItems: 'Spend and cashflow items',
    systemEncryptionExit: '🛡️ System, Encryption & Exit Resilience Simulator',
    testPostureAgainst: 'Test posture against hardware loss or platform exit',
    normal: 'Normal',
    hardwareFails: 'Hardware Fails',
    leaveHarness: 'Leave Harness',
    primaryStore: 'Primary Store',
    sqlcipherAesLive: 'SQLCipher AES-256 Live',
    localVault: 'Local workspace',
    encryptedBackups: 'Encrypted Backups',
    vacuumIntoSnapshots: {
      one: '{count} VACUUM INTO snapshot (latest: {latest})',
      other: '{count} VACUUM INTO snapshots (latest: {latest})',
    },
    scheduledEveryH: 'Scheduled every 6h',
    tierIsolation: 'Tier 1 Isolation',
    physicalOsProcess: 'Physical OS-process air-gap (zero MCP access)',
    dataRecovery: 'Data Recovery',
    restoreEncryptedVacuum: 'Restore encrypted VACUUM INTO snapshot from Arq + macOS Keychain backup',
    dataExposure: 'Data Exposure',
    zeroPlaintextSqlite: 'Zero plaintext SQLite on disk; AES-256-CBC + HMAC-SHA512 resists offline theft',
    recoveryTime: 'Recovery Time',
    minsAnyFresh: '< 15 mins on any fresh Mac with Keychain + SQLCipher',
    vendorLock: 'Vendor Lock-In',
    zeroStandardSqlite: 'Zero — standard SQLite/SQLCipher + open JSON/Markdown exports + MPL-2.0 ThoughtKnot UI',
    dataPortability: 'Data Portability',
    everyRecordUses: 'Every record uses canonical JSON envelope; works in Local PWA, CLI, or PowerApps',
    standaloneHtml: 'Standalone HTML',
    readOnlyHtml: 'Read-only HTML & Print/PDF exports require zero server',
  });

  const mk = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const svgEl = (tag, attrs = {}) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };

  const st5 = {
    finMode: 'summary',
    simScenario: 'normal',
  };

  function numVal(rec, keys) {
    for (const k of keys) {
      const n = Number(rec?.[k]);
      if (Number.isFinite(n)) return n;
    }
    return 0;
  }

  /** Widget 1: Finance Flight Strip + 12-Month Spend Trajectory Bar Chart SVG */
  function renderFinanceChartCard({ spendOngoing = [], spendOneOff = [], onSelect }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', say('spendCashflowTrajectory')));
    left.appendChild(mk('span', 'mm-sub', say('monthOngoingBaseline')));
    head.appendChild(left);

    const strip = mk('div', 'mm-mode-pill');
    for (const [m, lbl] of [
      ['summary', say('summary')],
      ['monthly', say('moChart')],
      ['items', say('itemised')],
    ]) {
      const b = mk('button', st5.finMode === m ? 'active' : '', lbl);
      b.type = 'button';
      b.onclick = () => {
        st5.finMode = m;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      strip.appendChild(b);
    }
    head.appendChild(strip);
    card.appendChild(head);

    const monthlyBase = spendOngoing.reduce((a, r) => a + numVal(r, ['monthly_aud', 'monthly', 'amount']), 0);
    const totalOneOff = spendOneOff.reduce((a, r) => a + numVal(r, ['amount_aud', 'amount', 'cost']), 0);
    const fmt = (n) => window.__TK_REGION__.region().number(Math.round(n));

    if (st5.finMode === 'items') {
      const tbl = mk('table', 'mm-table');
      const tbody = document.createElement('tbody');
      for (const [store, r] of [
        ...spendOngoing.map((x) => ['spend_ongoing', x]),
        ...spendOneOff.map((x) => ['spend_one_off', x]),
      ]) {
        const tr = document.createElement('tr');
        tr.appendChild(mk('td', '', store === 'spend_ongoing' ? say('ongoing') : say('oneOff')));
        tr.appendChild(mk('td', '', r.title || r.vendor || r.id));
        tr.appendChild(mk('td', 'mm-mono', fmt(numVal(r, ['monthly_aud', 'amount_aud', 'monthly', 'amount', 'cost']))));
        tr.onclick = () => onSelect && onSelect(store, r);
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      const tScroll = mk('div', 'mm-table-scroll');
      tScroll.tabIndex = 0;
      tScroll.setAttribute('role', 'region');
      tScroll.setAttribute('aria-label', say('spendCashflowItems'));
      tScroll.appendChild(tbl);
      card.appendChild(tScroll);
      return card;
    }

    // 12-month stacked SVG bar chart
    const months = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const label = d.toISOString().slice(0, 7);
      const oneOffSlice = i === 0 ? totalOneOff : 0;
      months.push({ label, ongoing: monthlyBase, oneOff: oneOffSlice, total: monthlyBase + oneOffSlice });
    }
    const maxV = Math.max(100, ...months.map((m) => m.total));
    const svg = svgEl('svg', { viewBox: '0 0 960 190' });
    svg.style.width = '100%';
    svg.style.maxHeight = '195px';

    months.forEach((m, i) => {
      const x = 36 + i * 76;
      const hOng = Math.round((m.ongoing / maxV) * 130);
      const hOne = Math.round((m.oneOff / maxV) * 130);
      const yOng = 152 - hOng;
      const yOne = yOng - hOne;
      svg.appendChild(
        svgEl('rect', {
          x,
          y: yOng,
          width: 46,
          height: Math.max(2, hOng),
          rx: 4,
          fill: 'var(--tk-brand)',
          opacity: 0.85,
        }),
      );
      if (hOne > 0) {
        svg.appendChild(
          svgEl('rect', { x, y: yOne, width: 46, height: hOne, rx: 4, fill: 'var(--tk-warn)', opacity: 0.9 }),
        );
      }
      svg.appendChild(
        svgEl('text', { x: x + 23, y: 170, 'text-anchor': 'middle', fill: 'var(--tk-muted)', 'font-size': 10 }),
      ).textContent = m.label.slice(2);
      svg.appendChild(
        svgEl('text', {
          x: x + 23,
          y: Math.max(14, yOne - 4),
          'text-anchor': 'middle',
          fill: 'var(--tk-ink)',
          'font-size': 9.5,
        }),
      ).textContent = fmt(m.total);
    });

    const wrap = mk('div', 'mm-hill-wrap');
    wrap.appendChild(svg);
    card.appendChild(wrap);
    return card;
  }

  /** Widget 2: Backup & Exit Resilience Simulator */
  function renderResilienceSimulatorCard({ backupStatus = null, sqlcipherConnected = false }) {
    const card = mk('section', 'mm-card');
    const head = mk('div', 'mm-section-head');
    const left = mk('div');
    left.appendChild(mk('h2', '', say('systemEncryptionExit')));
    left.appendChild(mk('span', 'mm-sub', say('testPostureAgainst')));
    head.appendChild(left);

    const btns = mk('div', 'mm-icon-group');
    for (const [id, lbl] of [
      ['normal', say('normal')],
      ['hardware_loss', say('hardwareFails')],
      ['leave_platform', say('leaveHarness')],
    ]) {
      const b = mk('button', 'mm-icon-btn' + (st5.simScenario === id ? ' active' : ''), lbl);
      b.type = 'button';
      b.onclick = () => {
        st5.simScenario = id;
        if (window.__TK_RERENDER__) window.__TK_RERENDER__();
      };
      btns.appendChild(b);
    }
    head.appendChild(btns);
    card.appendChild(head);

    const scenarios = {
      normal: [
        [say('primaryStore'), sqlcipherConnected ? say('sqlcipherAesLive') : say('localVault'), 'ok'],
        [
          say('encryptedBackups'),
          backupStatus
            ? say('vacuumIntoSnapshots', { count: backupStatus.count, latest: backupStatus.latest || 'ok' })
            : say('scheduledEveryH'),
          'ok',
        ],
        [say('tierIsolation'), say('physicalOsProcess'), 'ok'],
      ],
      hardware_loss: [
        [say('dataRecovery'), say('restoreEncryptedVacuum'), 'ok'],
        [say('dataExposure'), say('zeroPlaintextSqlite'), 'ok'],
        [say('recoveryTime'), say('minsAnyFresh'), 'brand'],
      ],
      leave_platform: [
        [say('vendorLock'), say('zeroStandardSqlite'), 'ok'],
        [say('dataPortability'), say('everyRecordUses'), 'ok'],
        [say('standaloneHtml'), say('readOnlyHtml'), 'brand'],
      ],
    };

    const wells = mk('div', 'mm-wells');
    for (const [title, desc, tone] of scenarios[st5.simScenario] || scenarios.normal) {
      const w = mk('div', 'mm-well');
      w.appendChild(mk('div', 'mm-micro', title));
      w.appendChild(mk('span', 'mm-badge ' + tone, desc));
      wells.appendChild(w);
    }
    card.appendChild(wells);
    return card;
  }

  window.__TK_STAGE5__ = {
    renderFinanceChartCard,
    renderResilienceSimulatorCard,
  };
})();
