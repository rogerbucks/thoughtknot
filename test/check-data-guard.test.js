// proves: storage_contract
// Unit tests for scripts/check-data-guard.mjs (fast pre-commit / pre-push privacy and data-file guard).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import {
  MAX_BLOB_BYTES,
  checkAuthorEmail,
  checkFileEntry,
  findAuIdProblems,
  loadPrivateTerms,
} from '../scripts/check-data-guard.mjs';

const buf = (s) => Buffer.from(s, 'utf8');

describe('check-data-guard file and path rules', () => {
  test('blocks databases, keys, encrypted blobs, .env files, and sensitive folders', () => {
    for (const bad of [
      'studio.sqlite',
      'data/notes.db',
      'vault/export.json',
      'private/health.md',
      'quarantine/scan.txt',
      '.env',
      '.env.local',
      'cert.pem',
      'backup.enc',
    ]) {
      const probs = checkFileEntry(bad, buf('ok'));
      assert.ok(probs.length > 0, `expected ${bad} to be refused`);
    }
    assert.deepEqual(checkFileEntry('.env.example', buf('PORT=3000\n')), []);
    assert.deepEqual(checkFileEntry('packages/core/src/secrets.ts', buf('export const x = 1;\n')), []);
  });

  test('blocks unapproved data/media files outside fixture and asset allowlists', () => {
    for (const bad of ['bank-statement.pdf', 'export.csv', 'notes/audio.m4a', 'scan.png', 'dump.zip']) {
      const probs = checkFileEntry(bad, Buffer.from([0, 1, 2, 3]));
      assert.equal(probs[0]?.rule, 'unapproved-data-file', `expected unapproved-data-file for ${bad}`);
    }
    for (const ok of [
      'packages/core/test/fixtures/graphviz/sample.json.gz',
      'packages/research/rebuild/pictures/canvas.jpg',
      'python/graph_spec/conformance/Standards/sample.docx',
      'docs/architecture.png',
    ]) {
      assert.deepEqual(checkFileEntry(ok, Buffer.from([0, 1, 2, 3])), [], `expected ${ok} to be allowed`);
    }
  });

  test('blocks Tier-1 markers in data/note files without false alerts on source code or tests', () => {
    const mdProbs = checkFileEntry('notes/entry.md', buf('---\nzone: private\n---\nhello\n'));
    assert.equal(mdProbs[0]?.rule, 'tier1-marker');
    const jsonProbs = checkFileEntry('data/item.json', buf('{\n  "privacy_tier": "tier1_private"\n}\n'));
    assert.equal(jsonProbs[0]?.rule, 'tier1-marker');

    assert.deepEqual(
      checkFileEntry('packages/studio/src/intake.mjs', buf('const privacyTier = "tier1_private";\n')),
      [],
    );
    assert.deepEqual(checkFileEntry('packages/studio/test/intake.test.mjs', buf('zone: private\n')), []);
  });

  test('blocks oversized files and secrets', () => {
    const big = checkFileEntry('docs/huge.txt', Buffer.alloc(MAX_BLOB_BYTES + 1, 65));
    assert.equal(big[0]?.rule, 'large-file');

    const pemHeader = ['-----BEGIN ', 'PRIVATE KEY-----'].join('');
    const sec = checkFileEntry('src/config.js', buf(`const key = "${pemHeader}";\n`));
    assert.equal(sec[0]?.rule, 'private-key');
  });

  test('loads optional local private-terms blocklist with whole-word, separator-agnostic numbers, and re: support', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tk-terms-'));
    try {
      const p = join(dir, 'private-terms.txt');
      writeFileSync(p, '# comment\n\nSecretEntityName\nsam\n062-123\nre:acct-\\d{4}\nxy\n');
      const terms = loadPrivateTerms(p);
      assert.equal(terms.length, 4);
      const probs = checkFileEntry('docs/note.md', buf('Mentioned SecretEntityName here\n'), { privateTerms: terms });
      assert.equal(probs.length, 1);
      assert.equal(probs[0].rule, 'private-term');
      assert.equal(probs[0].col, 11);
      assert.match(probs[0].what, /private-terms\.txt:3 \(S••••••e, 16 chars\)/);
      assert.ok(!JSON.stringify(probs).toLowerCase().includes('secretentityname'));
      // Whole-word boundary: "sam" must not false-alert on "sample", but must catch "Sam"
      assert.deepEqual(checkFileEntry('docs/ok.md', buf('A sample diagram\n'), { privateTerms: terms }), []);
      assert.equal(
        checkFileEntry('docs/hit.md', buf('Call Sam today\n'), { privateTerms: terms })[0]?.rule,
        'private-term',
      );
      // Separator-agnostic number: 062-123 catches 062123, 062 123, and 062-123
      for (const variant of ['062123', '062 123', '062-123']) {
        assert.equal(
          checkFileEntry('docs/bank.md', buf(`code ${variant}\n`), { privateTerms: terms })[0]?.rule,
          'private-term',
        );
      }
      // Explicit local regex line (re:...)
      assert.equal(
        checkFileEntry('docs/re.md', buf('ref acct-9876\n'), { privateTerms: terms })[0]?.rule,
        'private-term',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('catches AU ABN, TFN, ACN, Medicare, BSB, bank account, and passport patterns', () => {
    // Valid checksum test numbers constructed dynamically so this test file itself stays clean.
    const abn = ['51', '824', '753', '556'].join(' ');
    const tfn = ['865', '414', '088'].join(' ');
    const acn = ['004', '085', '616'].join(' ');
    const med = ['2123', '45670', '1'].join(' ');
    const bsb = ['062', '123'].join('-');
    assert.equal(findAuIdProblems(`ABN: ${abn}`)[0]?.rule, 'au-abn');
    assert.equal(findAuIdProblems(`TFN ${tfn}`)[0]?.rule, 'au-tfn');
    assert.equal(findAuIdProblems(`ACN ${acn}`)[0]?.rule, 'au-acn');
    assert.equal(findAuIdProblems(`Medicare ${med}`)[0]?.rule, 'au-medicare');
    assert.equal(findAuIdProblems(`BSB: ${bsb}`)[0]?.rule, 'au-bsb');
    assert.equal(findAuIdProblems(['Account', 'No:', '98765432'].join(' '))[0]?.rule, 'bank-account');
    assert.equal(findAuIdProblems(['Passport:', 'PA' + '1234567'].join(' '))[0]?.rule, 'au-passport');
    // Invalid checksums must not false-alert
    assert.deepEqual(findAuIdProblems(`ABN: 51 824 753 557`), []);
    assert.deepEqual(findAuIdProblems(`TFN: 865 414 089`), []);
  });

  test('enforces noreply author emails', () => {
    assert.deepEqual(checkAuthorEmail('264575592+rogerbucks@users.noreply.github.com'), []);
    assert.deepEqual(checkAuthorEmail('noreply@anthropic.com'), []);
    assert.equal(checkAuthorEmail(['person', 'icloud.com'].join('@'))[0]?.rule, 'author-email');
  });
});
