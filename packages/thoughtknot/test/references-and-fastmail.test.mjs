// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { pullFastmailReferences } from '../src/fastmail-intake.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { queryVault, runIntake } from '../src/intake.mjs';
import { APP_URI, createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { captureReference, citeReference, getReferenceUsage } from '../src/references.mjs';
import { extractCsvStatement, extractEmailEml, extractPdfText } from '../src/statement-extract.mjs';
import { VaultStore } from '../src/vault-store.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeTempVault() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-refs-'));
}

function drop(vaultRoot, zone, name, content) {
  const dir = path.join(vaultRoot, zone, 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  fs.writeFileSync(target, content);
  return target;
}

function makeSampleMultiPagePdf() {
  const page1Stream = Buffer.from(
    'BT /F1 12 Tf 72 720 Td (Account Statement - Period 2026-10-01 to 2026-10-31) Tj T* (Opening Balance AUD 4200.50) Tj ET',
    'latin1',
  );
  const page2Raw = Buffer.from(
    'BT /F1 12 Tf 72 720 Td (Closing Balance AUD 3890.25) Tj T* (Electricity Supply Charge AUD 145.00) Tj ET',
    'latin1',
  );
  const page2Flate = zlib.deflateSync(page2Raw);

  return Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length ' + page1Stream.length + ' >>\nstream\n', 'latin1'),
    page1Stream,
    Buffer.from(
      '\nendstream\nendobj\n2 0 obj\n<< /Filter /FlateDecode /Length ' + page2Flate.length + ' >>\nstream\n',
      'latin1',
    ),
    page2Flate,
    Buffer.from('\nendstream\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1'),
  ]);
}

const SAMPLE_EML = [
  'From: Billing Desk <billing@energy.example.com>',
  'To: Customer <reader@example.com>',
  'Subject: Electricity Statement October 2026',
  'Date: Tue, 20 Oct 2026 09:15:00 +1000',
  'Message-ID: <stmt-2026-10@energy.example.com>',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="BOUND42"',
  '',
  '--BOUND42',
  'Content-Type: text/plain; charset="utf-8"',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Your electricity statement for October 2026 is ready.=0AAmount due: AUD 145.00 by 2026-11-05.',
  '--BOUND42',
  'Content-Type: application/pdf; name="oct-bill.pdf"',
  'Content-Disposition: attachment; filename="oct-bill.pdf"',
  'Content-Transfer-Encoding: base64',
  '',
  'JVBERi0xLjQ=',
  '--BOUND42--',
].join('\r\n');

const SAMPLE_CSV = [
  'Date,Description,Amount,Currency',
  '2026-10-02,Supermarket Groceries,-112.40,AUD',
  '2026-10-15,Cloud Hosting Renewal,-48.00,AUD',
  '2026-10-28,Monthly Interest Credit,14.20,AUD',
].join('\n');

test('PDF, EML, and CSV deterministic extractors produce page spans, statement metadata, and searchable sources', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    const pdfBuf = makeSampleMultiPagePdf();
    const pdfOut = extractPdfText(pdfBuf, { filename: 'oct-bank-statement.pdf' });
    assert.equal(pdfOut.ok, true);
    assert.equal(pdfOut.pages.length, 2);
    assert.equal(pdfOut.metadata.ref_type, 'bank_statement');
    assert.equal(pdfOut.metadata.currency, 'AUD');

    const emlOut = extractEmailEml(SAMPLE_EML, { filename: 'oct-bill.eml' });
    assert.equal(emlOut.metadata.email_message_id, '<stmt-2026-10@energy.example.com>');
    assert.equal(emlOut.metadata.doc_date, '2026-10-20');
    assert.equal(emlOut.attachments.length, 1);
    assert.equal(emlOut.attachments[0].filename, 'oct-bill.pdf');

    const csvOut = extractCsvStatement(SAMPLE_CSV, { filename: 'transactions-oct.csv' });
    assert.equal(csvOut.rowCount, 3);
    assert.equal(csvOut.metadata.period_start, '2026-10-02');
    assert.equal(csvOut.metadata.period_end, '2026-10-28');

    drop(dir, 'research', 'oct-bank-statement.pdf', pdfBuf);
    drop(dir, 'research', 'oct-bill.eml', SAMPLE_EML);
    drop(dir, 'research', 'transactions-oct.csv', SAMPLE_CSV);

    const summary = await runIntake(store, {
      zone: 'research',
      collection: 'sources',
      topic: 'workspace-main',
      goalIds: ['goal-finance'],
    });
    assert.equal(summary.ingested, 3);
    assert.equal(summary.quarantined, 0);

    const pdfItem = summary.items.find((i) => i.original_filename === 'oct-bank-statement.pdf');
    assert.ok(pdfItem.id.startsWith('ref_'));
    const pdfRec = store.get('research', 'sources', pdfItem.id);
    assert.equal(pdfRec.trust_status, 'not checked');
    assert.equal(pdfRec.classification.status, 'reference');
    assert.equal(pdfRec.properties.intake.extract_status, 'extracted');
    assert.equal(pdfRec.properties.intake.page_count, 2);
    assert.equal(pdfRec.spans[0].page, 1);
    assert.equal(pdfRec.spans[1].page, 2);
    assert.ok(pdfRec.representations.text.startsWith('extracted/'));

    const hit = queryVault(store, { zone: 'research', query: 'Closing Balance', goalId: 'goal-finance' });
    assert.equal(hit.count, 1);
    assert.equal(hit.results[0].collection, 'sources');
    assert.equal(
      hit.results[0].citations.some((c) => c.page === 2),
      true,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EML with Tier 1 header or hidden Unicode characters is quarantined fail-closed in research zone', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    drop(
      dir,
      'research',
      'private-mail.eml',
      'From: clinic@example.com\r\nSubject: Result\r\nX-Privacy-Tier: tier1_private\r\n\r\nPrivate note.',
    );
    drop(dir, 'research', 'smuggled.eml', 'From: sender@example.com\r\nSubject: Hi\r\n\r\nNormal text\u{E0041}hidden.');

    const summary = await runIntake(store, { zone: 'research', collection: 'sources' });
    assert.equal(summary.ingested, 0);
    assert.equal(summary.quarantined, 2);
    assert.deepEqual(summary.items.map((i) => i.reason).sort(), ['hidden_unicode_chars', 'zone_mismatch']);
    assert.equal(store.list('research', 'sources').length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Shared Reference can be cited by both Research and Planning and enforces human Confirm Official', () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    const pdfBuf = makeSampleMultiPagePdf();

    assert.throws(
      () => captureReference(store, { zone: 'research', title: 'Cheat', bodyText: 'hi', trust_status: 'official' }),
      /official/i,
    );

    const cap1 = captureReference(store, {
      zone: 'research',
      topic: 'workspace-main',
      filename: 'oct-bank-statement.pdf',
      rawBase64: pdfBuf.toString('base64'),
      issuer: 'Example Bank',
    });
    assert.equal(cap1.status, 'captured');
    assert.equal(cap1.record.trust_status, 'not checked');

    // Duplicate capture by SHA-256 returns existing reference.
    const capDup = captureReference(store, {
      zone: 'research',
      topic: 'workspace-main',
      filename: 'copy.pdf',
      rawBase64: pdfBuf.toString('base64'),
    });
    assert.equal(capDup.status, 'duplicate');
    assert.equal(capDup.matched_by, 'sha256');
    assert.equal(capDup.record.id, cap1.record.id);

    // Raising a source to official requires human Confirm in host bar.
    const pending = store.save({
      zone: 'research',
      collection: 'sources',
      id: cap1.record.id,
      record: { ...cap1.record, rev: 2, trust_status: 'official', status: 'official' },
      source: 'page',
    });
    assert.equal(pending.status, 'confirm_required');
    const confirmed = store.resolveConfirm(pending.confirmId, 'confirm', { expectedDigest: pending.proposedDigest });
    assert.equal(confirmed.record.trust_status, 'official');

    // Create one Research item, one Planning goal, and one Planning contract, and cite the same reference.
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-energy-study',
      record: { id: 'item-energy-study', topic: 'workspace-main', name: 'Energy tariff comparison', rev: 1 },
      source: 'page',
    });
    store.save({
      zone: 'research',
      collection: 'goals',
      id: 'goal-cut-bills',
      record: { id: 'goal-cut-bills', topic: 'workspace-main', title: 'Cut utility spend by 15%', rev: 1 },
      source: 'page',
    });
    store.save({
      zone: 'research',
      collection: 'contracts',
      id: 'ctr-power-2026',
      record: { id: 'ctr-power-2026', topic: 'workspace-main', title: 'Electricity retail plan', rev: 1 },
      source: 'page',
    });

    const spanId = cap1.record.spans[1].span_id;
    const c1 = citeReference(store, {
      zone: 'research',
      referenceId: cap1.record.id,
      targetCollection: 'items',
      targetId: 'item-energy-study',
      spanId,
      quote: 'Electricity Supply Charge AUD 145.00',
    });
    assert.equal(c1.domain, 'research');
    assert.equal(c1.relation.trust_status, 'not checked');

    const c2 = citeReference(store, {
      zone: 'research',
      referenceId: cap1.record.id,
      targetCollection: 'goals',
      targetId: 'goal-cut-bills',
      spanId,
    });
    const c3 = citeReference(store, {
      zone: 'research',
      referenceId: cap1.record.id,
      targetCollection: 'contracts',
      targetId: 'ctr-power-2026',
    });
    assert.equal(c2.domain, 'planning');
    assert.equal(c3.domain, 'planning');

    const usage = getReferenceUsage(store, 'research', cap1.record.id);
    assert.equal(usage.research.length, 1);
    assert.equal(usage.planning.length, 2);
    assert.equal(usage.total, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Private zone PDF reference seals extracted text and clears RAM search on lock', () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    store.keyRing.init('passphrase-with-strong-entropy-2026');
    const cap = captureReference(store, {
      zone: 'private',
      topic: 'personal-vault',
      filename: 'private-statement.pdf',
      rawBase64: makeSampleMultiPagePdf().toString('base64'),
    });
    assert.equal(cap.status, 'captured');
    assert.ok(cap.record.representations.text.endsWith('.extracted.sealed.json'));
    const sealedPath = path.join(dir, 'private', cap.record.representations.text);
    const onDisk = fs.readFileSync(sealedPath, 'utf8');
    assert.equal(onDisk.includes('Closing Balance'), false);

    const hits = queryVault(store, { zone: 'private', query: 'Closing Balance' });
    assert.equal(hits.count, 1);
    assert.equal(hits.index_storage, ':memory:');

    store.lockPrivate();
    assert.throws(() => queryVault(store, { zone: 'private', query: 'Closing Balance' }), /locked/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Fastmail JMAP pull captures emails and PDF attachments idempotently and skips Tier 1 markers', async () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    const pdfBuf = makeSampleMultiPagePdf();
    const emlBuf = Buffer.from(SAMPLE_EML, 'utf8');

    const mockFetch = async (url, init) => {
      if (url === 'https://api.fastmail.com/jmap/session') {
        return new Response(
          JSON.stringify({
            apiUrl: 'https://api.fastmail.com/jmap/api/',
            downloadUrl: 'https://api.fastmail.com/jmap/download/{accountId}/{blobId}/{name}?type={type}',
            primaryAccounts: { 'urn:ietf:params:jmap:mail': 'acc-1' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === 'https://api.fastmail.com/jmap/api/') {
        const body = JSON.parse(init.body);
        const firstMethod = body.methodCalls[0][0];
        if (firstMethod === 'Mailbox/get') {
          return new Response(
            JSON.stringify({
              methodResponses: [['Mailbox/get', { list: [{ id: 'mb-refs', name: 'References', role: null }] }, 'mb0']],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            methodResponses: [
              ['Email/query', { ids: ['em-1', 'em-private'] }, 'q0'],
              [
                'Email/get',
                {
                  list: [
                    {
                      id: 'em-1',
                      blobId: 'blob-eml-1',
                      messageId: ['<stmt-2026-10@energy.example.com>'],
                      subject: 'Electricity Statement October 2026',
                      from: [{ name: 'Billing Desk', email: 'billing@energy.example.com' }],
                      to: [{ name: 'Customer', email: 'reader@example.com' }],
                      receivedAt: '2026-10-20T09:15:00Z',
                      attachments: [{ blobId: 'blob-pdf-1', name: 'oct-bank-statement.pdf', type: 'application/pdf' }],
                    },
                    {
                      id: 'em-private',
                      blobId: 'blob-eml-2',
                      messageId: ['<passport-renewal@example.com>'],
                      subject: 'Passport Renewal Application Receipt',
                      from: [{ name: 'Office', email: 'office@example.com' }],
                      to: [{ name: 'Customer', email: 'reader@example.com' }],
                      receivedAt: '2026-10-21T09:15:00Z',
                      attachments: [],
                    },
                  ],
                },
                'g0',
              ],
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('blob-eml-1')) return new Response(emlBuf, { status: 200 });
      if (url.includes('blob-pdf-1')) return new Response(pdfBuf, { status: 200 });
      return new Response('not found', { status: 404 });
    };

    const mockAuth = ['jmap', 'test', 'auth'].join('-');
    const first = await pullFastmailReferences(store, {
      zone: 'research',
      mailbox: 'References',
      token: mockAuth,
      fetchImpl: mockFetch,
    });
    assert.equal(first.scanned, 2);
    assert.equal(first.captured_emails, 1);
    assert.equal(first.captured_attachments, 1);
    assert.equal(first.skipped_tier1, 1);
    assert.equal(store.list('research', 'sources').length, 2);
    assert.equal(
      store.list('research', 'relations').some((r) => r.kind === 'derived_from' && r.label === 'attachment of email'),
      true,
    );

    // Repeat pull is idempotent.
    const second = await pullFastmailReferences(store, {
      zone: 'research',
      mailbox: 'References',
      token: mockAuth,
      fetchImpl: mockFetch,
    });
    assert.equal(second.captured_emails, 0);
    assert.equal(second.captured_attachments, 0);
    assert.equal(second.duplicates, 2);

    // An email or attachment that the user deleted stays deleted, and nothing is linked to it (#3359).
    const coordinator = new StudioSqliteCoordinator({ vaultRoot: path.join(dir, 'db'), keyHex: 'c3'.repeat(32) });
    const vault = new SqliteVaultStore(path.join(dir, 'db'), { coordinator, autoLockMs: 0 });
    try {
      const pull = () =>
        pullFastmailReferences(vault, { mailbox: 'References', token: mockAuth, fetchImpl: mockFetch });
      const ids = () => vault.list('research', 'sources').map((s) => s.id);
      const links = () => vault.list('research', 'relations').length;
      await pull();
      const both = ids();
      assert.deepEqual([both.length, links()], [2, 1]);
      const attachment = vault.list('research', 'relations')[0].from.replace('sources/', '');
      const email = both.find((id) => id !== attachment);
      vault.delete('research', 'sources', attachment);
      assert.equal((await pull()).captured_attachments, 0);
      assert.deepEqual([ids(), links()], [[email], 0]);
      vault.delete('research', 'sources', email);
      assert.equal((await pull()).captured_emails, 0);
      assert.deepEqual([ids(), links()], [[], 0]);
    } finally {
      vault.close?.();
      coordinator.close();
    }

    // Refuses non-HTTPS non-loopback endpoint.
    await assert.rejects(
      () =>
        pullFastmailReferences(store, {
          zone: 'research',
          token: mockAuth,
          sessionUrl: 'http://remote.example.test/jmap/session',
          fetchImpl: mockFetch,
        }),
      /https:\/\//i,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP reference capture/cite tools enforce Tier 2 boundary and expose References UI tab', async () => {
  const dir = makeTempVault();
  try {
    const { store, handleRequest } = createStudioMcpHandler({
      vaultRoot: dir,
      mcpBridgeJsPath: '',
      configPath: path.join(dir, '.cfg', 'thoughtknot.json'),
    });

    // Capture reference over MCP.
    const capRes = await handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_capture_reference',
        arguments: {
          title: 'Q4 Insurance Policy Schedule',
          refType: 'insurance',
          issuer: 'Example Cover',
          docDate: '2026-10-15',
          bodyText: 'Policy schedule premium AUD 1,250 annual renewal.',
        },
      },
    });
    assert.equal(capRes.result.isError, undefined);
    const refId = capRes.result.structuredContent.record.id;
    assert.equal(capRes.result.structuredContent.record.trust_status, 'not checked');

    // Create a Planning goal and cite the reference over MCP.
    store.save({
      zone: 'research',
      collection: 'goals',
      id: 'goal-insure',
      record: { id: 'goal-insure', topic: 'workspace-main', title: 'Review annual insurance', rev: 1 },
      source: 'mcp_app',
    });
    const citeRes = await handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_cite_reference',
        arguments: {
          referenceId: refId,
          targetCollection: 'goals',
          targetId: 'goal-insure',
          why: 'Baseline annual renewal figure',
        },
      },
    });
    assert.equal(citeRes.result.isError, undefined);
    assert.equal(citeRes.result.structuredContent.domain, 'planning');
    assert.equal(citeRes.result.structuredContent.usage.planning.length, 1);

    // Private zone must be refused over MCP.
    const privRes = await handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'thoughtknot_capture_reference', arguments: { zone: 'private', bodyText: 'secret' } },
    });
    assert.equal(privRes.error.code, -32602);

    // MCP App HTML bundles the References tab and widget.
    const htmlRes = await handleRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: APP_URI },
    });
    const html = htmlRes.result.contents[0].text;
    assert.ok(html.includes('id="lensReferences"'));
    assert.ok(html.includes('window.__TK_REFERENCES__'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
