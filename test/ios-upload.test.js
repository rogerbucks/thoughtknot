// Requirement: ios_app (ES§40).
// The no-click TestFlight upload (scripts/ios-prepare.mjs --upload): the key from 1Password is rebuilt as a PEM, lives
// only in a 0600 file in a 0700 temp folder for altool, and is never on a command line. Every command is a fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import {
  altoolArgs,
  ipaPath,
  main,
  readCredentials,
  rebuildPem,
  uploadIpa,
  uploadItem,
} from '../scripts/ios-prepare.mjs';

// A harmless label: rebuildPem keeps whatever label the key's own BEGIN and END lines carry.
const BEGIN = '-----BEGIN TEST BLOCK-----';
const END = '-----END TEST BLOCK-----';
// An obviously fake key: the base64 of a plain phrase, long enough to wrap at 64 characters.
const BODY = Buffer.from('this is not a key, only a plain phrase repeated so it wraps. '.repeat(3)).toString('base64');
const WRAPPED = `${BEGIN}\n${BODY.match(/.{1,64}/g).join('\n')}\n${END}\n`;
const ONE_LINE = `${BEGIN} ${BODY} ${END}`;
const FIELDS = { 'key id': 'FAKEKEYID1', 'issuer id': 'fake-issuer-id', 'private key': ONE_LINE };
const readOp = (reference) => FIELDS[reference.replace('op://Fake/Item/', '')];
const keyFileOf = (args) => args[args.indexOf('--p8-file-path') + 1];

function quietly(fn) {
  const log = console.log;
  console.log = () => {};
  try {
    fn();
  } finally {
    console.log = log;
  }
}

test('rebuildPem wraps a one-line key at 64 characters between its own markers', () => {
  assert.ok(BODY.length > 128);
  assert.equal(rebuildPem(ONE_LINE), WRAPPED);
  assert.ok(
    rebuildPem(ONE_LINE)
      .split('\n')
      .every((line) => line.length <= 64),
  );
});

test('rebuildPem drops spaces and line breaks in the body', () => {
  assert.equal(
    rebuildPem(` ${BEGIN} ${BODY.slice(0, 10)} \t${BODY.slice(10, 90)}\r\n${BODY.slice(90)} ${END} `),
    WRAPPED,
  );
});

test('rebuildPem leaves a key already in PEM form as it was', () => {
  assert.equal(rebuildPem(WRAPPED), WRAPPED);
  assert.equal(rebuildPem(ONE_LINE), WRAPPED);
});

test('rebuildPem refuses a key without its BEGIN and END lines, or with unmatched ones, without quoting it', () => {
  for (const text of [BODY, `${BEGIN} ${BODY}`, `${BODY} ${END}`, `${BEGIN} ${BODY} -----END OTHER-----`]) {
    assert.throws(
      () => rebuildPem(text),
      (error) => /BEGIN and END/.test(error.message) && !error.message.includes(BODY.slice(0, 20)),
    );
  }
});

test('rebuildPem refuses an empty or non-base64 body, without quoting it', () => {
  assert.throws(() => rebuildPem(`${BEGIN}\n${END}\n`), /empty/);
  assert.throws(() => rebuildPem(`${BEGIN}   \n ${END}`), /empty/);
  assert.throws(
    () => rebuildPem(`${BEGIN} not base64 !! ${END}`),
    (error) => /not base64/.test(error.message) && !/!!/.test(error.message),
  );
});

test('uploadItem needs THOUGHTKNOT_ASC_OP_ITEM and says so in one line', () => {
  assert.throws(
    () => uploadItem({}),
    (error) => /THOUGHTKNOT_ASC_OP_ITEM/.test(error.message) && !error.message.includes('\n'),
  );
  assert.equal(uploadItem({ THOUGHTKNOT_ASC_OP_ITEM: ' op://Fake/Item/ ' }), 'op://Fake/Item');
});

test('readCredentials reads the three fields and rebuilds the key', () => {
  assert.deepEqual(readCredentials('op://Fake/Item', readOp), {
    keyId: 'FAKEKEYID1',
    issuerId: 'fake-issuer-id',
    privateKey: WRAPPED,
  });
});

test('readCredentials says which field op could not read, without the reference', () => {
  const failing = () => {
    throw new Error('op: secret details');
  };
  assert.throws(
    () => readCredentials('op://Fake/Item', failing),
    (error) => /"key id"/.test(error.message) && !/Fake|secret/.test(error.message),
  );
});

test('the altool arguments name the temp key file and hold no key text', () => {
  const credentials = readCredentials('op://Fake/Item', readOp);
  const args = altoolArgs('/x/App.ipa', credentials, '/t/AuthKey_FAKEKEYID1.p8');
  assert.deepEqual(args, [
    'altool',
    '--upload-app',
    '-f',
    '/x/App.ipa',
    '-t',
    'ios',
    '--api-key',
    'FAKEKEYID1',
    '--api-issuer',
    'fake-issuer-id',
    '--p8-file-path',
    '/t/AuthKey_FAKEKEYID1.p8',
  ]);
  assert.ok(!args.join(' ').includes(BODY.slice(0, 20)));
  assert.ok(!args.join(' ').includes('BEGIN'));
});

const uploadFolders = () => readdirSync(tmpdir()).filter((name) => name.startsWith('ios-upload-'));

test('uploadIpa gives altool a 0600 key file in a 0700 folder, and deletes both after a success', () => {
  const before = uploadFolders();
  let seen;
  uploadIpa('/x/App.ipa', readCredentials('op://Fake/Item', readOp), (command, args) => {
    const file = keyFileOf(args);
    seen = {
      command,
      file,
      fileMode: statSync(file).mode & 0o777,
      dirMode: statSync(dirname(file)).mode & 0o777,
      text: readFileSync(file, 'utf8'),
    };
    return 0;
  });
  assert.equal(seen.command, 'xcrun');
  assert.match(seen.file, /AuthKey_FAKEKEYID1\.p8$/);
  assert.equal(seen.fileMode, 0o600);
  assert.equal(seen.dirMode, 0o700);
  assert.equal(seen.text, WRAPPED);
  assert.ok(!existsSync(seen.file) && !existsSync(dirname(seen.file)));
  assert.deepEqual(uploadFolders(), before);
});

test('uploadIpa deletes the key file and folder when altool fails, and says its exit code', () => {
  let file;
  assert.throws(
    () =>
      uploadIpa('/x/App.ipa', readCredentials('op://Fake/Item', readOp), (command, args) => {
        file = keyFileOf(args);
        return 7;
      }),
    (error) => /exit code 7/.test(error.message) && !error.message.includes(BODY),
  );
  assert.ok(!existsSync(file) && !existsSync(dirname(file)));
});

test('uploadIpa deletes the key file and folder when the runner throws', () => {
  let file;
  assert.throws(() =>
    uploadIpa('/x/App.ipa', readCredentials('op://Fake/Item', readOp), (command, args) => {
      file = keyFileOf(args);
      throw new Error('runner broke');
    }),
  );
  assert.ok(!existsSync(file) && !existsSync(dirname(file)));
});

function fakes(overrides = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      env: { THOUGHTKNOT_ASC_OP_ITEM: 'op://Fake/Item' },
      exists: () => true,
      prepare: () => (calls.push('prepare'), 3),
      copy: () => calls.push('copy'),
      buildNumber: () => '42',
      buildApp: () => calls.push('build'),
      readOp: (reference) => (calls.push('op'), readOp(reference)),
      run: (command, args) => (calls.push(`run ${command} ${args[0]}`), 0),
      ...overrides,
    },
  };
}

test('--upload with THOUGHTKNOT_ASC_OP_ITEM unset stops before preparing or building anything', () => {
  const { calls, deps } = fakes({ env: {} });
  assert.throws(() => main(['--upload'], deps), /THOUGHTKNOT_ASC_OP_ITEM/);
  assert.deepEqual(calls, []);
});

test('--upload implies --build, then uploads the .ipa with altool', () => {
  const { calls, deps } = fakes();
  quietly(() => main(['--upload', '--root', '/fake/root'], deps));
  assert.deepEqual(calls, ['op', 'op', 'op', 'prepare', 'copy', 'build', 'run xcrun altool']);
  assert.match(ipaPath('/fake/root'), /gen\/apple\/build\/arm64\/ThoughtKnot\.ipa$/);
});

test('without --upload, 1Password and altool are never used, and --build alone does not upload', () => {
  const { calls, deps } = fakes({ env: {} });
  quietly(() => main(['--build'], deps));
  assert.deepEqual(calls, ['prepare', 'copy', 'build']);
});

test('a failing altool makes main throw with its exit code, and nothing printed holds the key or IDs', () => {
  const { deps } = fakes({ run: () => 9 });
  const printed = [];
  const log = console.log;
  console.log = (...parts) => printed.push(parts.join(' '));
  try {
    assert.throws(() => main(['--upload'], deps), /exit code 9/);
  } finally {
    console.log = log;
  }
  const all = printed.join('\n');
  assert.ok(!all.includes(BODY) && !all.includes('FAKEKEYID1') && !all.includes('fake-issuer-id'));
});
