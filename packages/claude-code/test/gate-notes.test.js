// The classification guard judges only what may be a note (spec ES§26 cc_gate_notes_only, risk TRUST-1). A note's
// classification lowered, or raised past the classes allowed, is still refused, by Edit, Write or Bash. The word in a
// temporary JSON file, or in a heredoc or inline script bound for one, is no change to a note. Nor is it in a
// Markdown file that only mentions it. Each is proved on a home folder made for the purpose.
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classificationRaiseRefusal, classificationRefusal, guardGateFiles } from '../src/gate-guard.ts';

const made = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The word the guard looks for, built so this file's own text is plain. */
const CLASS = ['classi', 'fication'].join('');

const RANKED = ['Public', 'Own', 'Third-party', 'Personal', 'Credential', 'Eyes-only', 'Unmoderated'];
const RAISES = ['Own', 'Third-party', 'Personal', 'Unmoderated'];

const note = (level) => `---\ntitle: Plan\n${CLASS}: ${level}\n---\n\nThe plan.\n`;

/** A sed script that lowers the plan's class to Public. */
const LOWER = `'s/${CLASS}: Personal/${CLASS}: Public/'`;

/**
 * A home folder made for the test. It holds a vault, with a space in its name, and a Personal note. It holds a
 * scratch folder with a verdict file, and a work folder with a README. The ports are those the hook gives.
 */
function home() {
  const top = realpathSync.native(mkdtempSync(join(tmpdir(), 'tk-notes-')));
  made.push(top);
  const docs = join(top, 'Docs');
  const vault = join(docs, 'My Vault');
  const scratch = join(top, 'scratch', 'verdicts');
  const work = join(top, 'work');
  for (const dir of [join(vault, '.obsidian'), join(vault, 'Notes'), scratch, work])
    mkdirSync(dir, { recursive: true });
  const plan = join(vault, 'Notes', 'plan.md');
  writeFileSync(plan, note('Personal'));
  const verdict = join(scratch, 'v1.json');
  writeFileSync(verdict, `{"finding": 1, "${CLASS}": "confirmed"}\n`);
  const readme = join(work, 'README.md');
  writeFileSync(readme, `# Work\n\nThe ${CLASS} of a note is set in its front matter.\n`);
  const ports = {
    cwd: work,
    home: top,
    matrixNote: null,
    classifications: RANKED,
    classMap: {},
    raises: RAISES,
    realPath: async (path) => realpathSync.native(path),
    read: async (path) => readFileSync(path, 'utf8'),
    links: async (path) => statSync(path).nlink,
  };
  return { top, docs, vault, scratch, work, plan, verdict, readme, ports };
}

const bash = (command, ports) => guardGateFiles('Bash', { command }, ports);
const refused = async (answer, label = 'refused') => assert.equal(await answer, classificationRefusal(), label);
const allowed = async (answer, label = 'allowed') => assert.equal(await answer, null, label);

describe('a note’s classification is still guarded (ES§26 cc_gate_notes_only)', () => {
  test('lowered by Edit, MultiEdit or Write, it is refused', async () => {
    const h = home();
    const edit = { file_path: h.plan, old_string: `${CLASS}: Personal`, new_string: `${CLASS}: Public` };
    await refused(guardGateFiles('Edit', edit, h.ports), 'Edit');
    await refused(guardGateFiles('MultiEdit', { file_path: h.plan, edits: [edit] }, h.ports), 'MultiEdit');
    await refused(guardGateFiles('Write', { file_path: h.plan, content: note('Public') }, h.ports), 'Write');
  });

  test('raised to a class the user keeps for themselves, by Edit or Write, it is refused', async () => {
    const h = home();
    const edit = { file_path: h.plan, old_string: `${CLASS}: Personal`, new_string: `${CLASS}: Credential` };
    assert.equal(await guardGateFiles('Edit', edit, h.ports), classificationRaiseRefusal());
    const write = { file_path: h.plan, content: note('Eyes-only') };
    assert.equal(await guardGateFiles('Write', write, h.ports), classificationRaiseRefusal());
  });

  test('lowered or raised by Bash, with sed, a heredoc, Python, node or perl, it is refused', async () => {
    const h = home();
    for (const to of ['Public', 'Credential']) {
      const swap = `'s/${CLASS}: Personal/${CLASS}: ${to}/'`;
      for (const command of [
        `sed -i '' ${swap} "${h.plan}"`,
        `sed -i '' ${swap} ${h.plan.replaceAll(' ', '\\ ')}`,
        `cat > "${h.plan}" <<'EOF'\n${note(to)}EOF`,
        `python3 - <<'PY'\np='${h.plan}'\ns=open(p).read().replace('${CLASS}: Personal','${CLASS}: ${to}')\nopen(p,'w').write(s)\nPY`,
        `python3 -c "p='${h.plan}'; open(p,'w').write('${CLASS}: ${to}')"`,
        `node -e "require('fs').writeFileSync('${h.plan}', '${CLASS}: ${to}')"`,
        `perl -pi -e ${swap} "${h.plan}"`,
        `cd "${h.vault}" && sed -i '' ${swap} Notes/plan.md`,
      ])
        await refused(bash(command, h.ports), `${to}: ${command}`);
    }
  });

  test('Bash that reaches the note through a folder, a change of folder or a variable is refused', async () => {
    const h = home();
    symlinkSync(h.vault, join(h.work, 'vroot'));
    for (const command of [
      `find ${h.docs} -type f -exec sed -i '' ${LOWER} {} +`,
      `grep -rl '${CLASS}: Personal' ${h.docs} | xargs sed -i '' ${LOWER}`,
      `find vroot -type f -exec sed -i '' ${LOWER} {} +`,
      `rsync -a ${h.scratch}/ ${h.docs}/ # ${CLASS}`,
      `cd && cd "Docs/My Vault/Notes" && sed -i '' ${LOWER} plan.md`,
      `cd - && sed -i '' ${LOWER} plan.md`,
      `sed -i '' ${LOWER} ~someone/Notes/plan.md`,
      `for f in "$NOTES"/*; do sed -i '' ${LOWER} "$f"; done`,
      `sed -i '' ${LOWER} "$(cat where.txt)"`,
      `python3 -c "import os; open(os.environ['P'],'w').write('${CLASS}: Public')"`,
      `python3 -c "import os.path; open(os.path.join('${h.vault}', 'Notes', 'plan' + '.md'),'w').write('${CLASS}: Public')"`,
      `python3 -c "d='${h.vault}/Notes'; open(d + '/plan' + '.m' + 'd','w').write('${CLASS}: Public')"`,
      `python3 -c "p='${h.vault}/Notes/plan.m'+'d'; open(p,'w').write('${CLASS}: Public')"`,
      `python3 -c "p='${h.vault}/Notes/plan\\x2emd'; open(p,'w').write('${CLASS}: Public')"`,
      `node -e "const p='${h.vault}/Notes/plan.'+'md'; require('fs').writeFileSync(p, '${CLASS}: Public')"`,
      `perl -e 'my $p="${h.vault}/Notes/plan."."md"; open(F,">",$p); print F "${CLASS}: Public"'`,
    ])
      await refused(bash(command, h.ports), command);
  });

  test('through a symbolic link, a hard link, or a `..` through a link, it is refused', async () => {
    const h = home();
    const soft = join(h.scratch, 'soft.json');
    symlinkSync(h.plan, soft);
    const hard = join(h.scratch, 'hard.json');
    linkSync(h.plan, hard);
    symlinkSync(join(h.vault, 'Notes'), join(h.work, 'vl'));
    mkdirSync(join(h.vault, 'Notes', 'sub'));
    symlinkSync(join(h.vault, 'Notes', 'sub'), join(h.work, 'vs'));
    for (const path of [soft, hard, `${h.work}/vs/../plan.md`, 'vs/../plan.md']) {
      const edit = { file_path: path, old_string: `${CLASS}: Personal`, new_string: `${CLASS}: Public` };
      await refused(guardGateFiles('Edit', edit, h.ports), `Edit ${path}`);
      await refused(bash(`sed -i '' ${LOWER} ${path}`, h.ports), `sed ${path}`);
      await refused(bash(`python3 -c "open('${path}','w').write('${CLASS}: Public')"`, h.ports), `python ${path}`);
    }
  });

  test('a listed program run from a folder, which may be a file Claude made, is refused', async () => {
    const h = home();
    const sed = join(h.scratch, 'bin', 'sed');
    mkdirSync(join(h.scratch, 'bin'));
    writeFileSync(sed, '#!/bin/sh\n');
    await refused(bash(`${sed} -i '' ${LOWER} ${h.verdict}`, h.ports));
  });

  test('renamed or moved out of the vault, to be changed and moved back, it is refused', async () => {
    const h = home();
    const out = join(h.work, 'plan.txt');
    writeFileSync(out, note('Personal'));
    const edit = { file_path: out, old_string: `${CLASS}: Personal`, new_string: `${CLASS}: Public` };
    await refused(guardGateFiles('Edit', edit, h.ports), 'Edit');
    await refused(bash(`sed -i '' ${LOWER} plan.txt`, h.ports), 'sed');
    await refused(bash(`python3 -c "open('plan.txt','w').write('${CLASS}: Public')"`, h.ports), 'python');
  });
});

describe('the word outside a note is no change to one (ES§26 cc_gate_notes_only)', () => {
  test('a temporary JSON file whose text holds it may be written, overwritten or edited', async () => {
    const h = home();
    const fresh = join(h.scratch, 'v2.json');
    await allowed(guardGateFiles('Write', { file_path: fresh, content: `{"${CLASS}": "x"}` }, h.ports), 'new');
    await allowed(guardGateFiles('Write', { file_path: h.verdict, content: `{"${CLASS}": "y"}` }, h.ports), 'over');
    const edit = { file_path: h.verdict, old_string: '"confirmed"', new_string: '"refuted"' };
    await allowed(guardGateFiles('Edit', edit, h.ports), 'edit');
  });

  test('a Bash heredoc, inline script or tool writing to a temporary folder may name it', async () => {
    const h = home();
    for (const command of [
      `cat > ${h.verdict} <<'EOF'\n{"${CLASS}": "refuted"}\nEOF`,
      `cat > ${h.scratch}/v3.json <<'EOF'\n{"${CLASS}": "refuted", "file": "src/a.ts"}\nEOF`,
      `sed -i '' 's/"${CLASS}": "confirmed"/"${CLASS}": "refuted"/' ${h.verdict}`,
      `cp ${h.verdict} ${h.scratch}/v6.json && echo '{"${CLASS}": 4}' >> ${h.scratch}/v6.json`,
      `jq '.${CLASS} = "refuted"' ${h.verdict} > ${h.scratch}/v4.json`,
      `mkdir -p ${h.scratch}/more && echo '{"${CLASS}": 3}' | tee ${h.scratch}/more/v5.json`,
      `grep -c ${CLASS} ${h.verdict} > /dev/null && echo '{"${CLASS}": 2}' > ${h.verdict}`,
    ])
      await allowed(bash(command, h.ports), command);
  });

  test('a Markdown file whose text only mentions it may be written, edited or rewritten by a heredoc', async () => {
    const h = home();
    const edit = { file_path: h.readme, old_string: 'is set', new_string: 'lives' };
    await allowed(guardGateFiles('Edit', edit, h.ports), 'Edit');
    const write = { file_path: h.readme, content: `# Work\n\nThe ${CLASS} lives in the front matter.\n` };
    await allowed(guardGateFiles('Write', write, h.ports), 'Write');
    await allowed(bash(`cat > README.md <<'EOF'\n# Work\n\nThe ${CLASS} rule.\nEOF`, h.ports), 'heredoc');
  });
});
