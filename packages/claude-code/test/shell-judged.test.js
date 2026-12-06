// The guards judge what a Bash command writes, not every word it holds (spec §26, risks TRUST-1 and TRUST-2). On
// 5 Dec 2026 they refused commands that only read, and test fixtures whose text looked like a guarded path. A plain
// command whose steps only read writes nothing, so its words are not judged. Its readers are a short list: cat, grep,
// find, ls, sed printing and the like. Nor is the text a heredoc hands to `cat` judged: it is the file's text, not a
// path. Everything else is judged as before, a Python heredoc too. A fixture is written by the Edit or Write tool
// instead, judged by its target alone. A real write is still refused, by every route the reviews of this change found.
// That is a write to the Cowork skill's settings, the vault plug-in's settings or the mod's data folder
// (gate_settings_per_device).
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coworkSettingsRefusal, guardGateFiles, vaultSettingsRefusal } from '../src/gate-guard.ts';
import { dataFolderAboveRefusal, dataFolderRefusal, guardDataFolder } from '../src/data-guard.ts';

const made = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The word the classification guard looks for, built so this file's own text is plain. */
const CLASS = ['classi', 'fication'].join('');

/**
 * A home folder, and the ports both guards take. It holds the Cowork skill with its settings, and a vault with the
 * plug-in's settings. It holds the mod's data folder under the Claude config folder, and a scratch folder.
 */
function home() {
  const top = realpathSync.native(mkdtempSync(join(tmpdir(), 'tk-reads-')));
  made.push(top);
  const skill = join(top, 'skills', 'thoughtknot-graph-notes');
  const vaultPlugin = join(top, 'vault', '.obsidian', 'plugins', 'thoughtknot');
  const data = join(top, '.claude', 'plugins', 'data', 'thoughtknot');
  const scratch = join(top, 'scratch');
  const work = join(top, 'work');
  for (const dir of [skill, vaultPlugin, data, scratch, join(work, 'packages', 'cowork', 'src')])
    mkdirSync(dir, { recursive: true });
  writeFileSync(join(skill, 'settings.json'), '{}');
  writeFileSync(join(vaultPlugin, 'data.json'), '{}');
  writeFileSync(join(data, 'settings.json'), '{}');
  writeFileSync(join(work, 'requirements.md'), "level: 'must'\n");
  const ports = {
    cwd: work,
    home: top,
    data,
    matrixNote: null,
    realPath: async (path) => realpathSync.native(path),
    read: async (path) => readFileSync(path, 'utf8'),
  };
  return { top, skill, vaultPlugin, data, scratch, work, ports };
}

const gate = (command, ports) => guardGateFiles('Bash', { command }, ports);
const dataGuard = (command, ports) => guardDataFolder('Bash', { command }, ports);

/** A Python heredoc that writes `text` to `file`, a test fixture as builders write them. */
const pythonWrites = (file, text) =>
  `python3 - <<'PY'\nfrom pathlib import Path\nPath('${file}').write_text(${JSON.stringify(text)})\nPY`;

/** The fixture strings of the refused edit of 5 Dec 2026: paths that only look like the guarded ones. */
const LOOKALIKES = "a = '/srv/vault/.claude/settings.json'\nb = '/srv/home/.claude/plugins/data/thoughtknot'\n";

describe('a command that only reads is not judged as a write (5 Dec 2026)', () => {
  test('grep with a pattern in brackets, piped to sort and uniq, is allowed', async () => {
    const h = home();
    const command = `grep -o "level: '[a-z]*'" ${h.work}/requirements.md | sort | uniq -c`;
    assert.equal(await gate(command, h.ports), null);
    assert.equal(await dataGuard(command, h.ports), null);
  });

  test('cat, grep and find, one wildcard before the word settings, are allowed', async () => {
    const h = home();
    const command = [
      'cat -n packages/cowork/src/waiting-proposal.ts',
      'grep -n export packages/core/src/blocks.ts',
      'grep -rn places packages/claude-code/src | head',
      "find packages -name 'editor-settings-env*'",
      'ls packages/*/src/editor-settings-env*',
    ].join('; ');
    assert.equal(await gate(command, h.ports), null);
    assert.equal(await dataGuard(command, h.ports), null);
  });

  test('reading the guarded files themselves is allowed, as the Read tool is', async () => {
    const h = home();
    for (const file of [join(h.skill, 'settings.json'), join(h.data, 'settings.json')]) {
      assert.equal(await gate(`cat ${file}`, h.ports), null, file);
      assert.equal(await dataGuard(`grep -n places ${file} | head -5`, h.ports), null, file);
    }
  });
});

describe('a fixture is the text of the file it is written to, not a path the command reaches (5 Dec 2026)', () => {
  test('the Edit or Write tool writing lookalike paths into a test file is allowed; a Python heredoc is judged whole', async () => {
    const h = home();
    const file = join(h.scratch, 'allowed-places-setting.test.js');
    for (const [tool, input] of [
      ['Write', { file_path: file, content: LOOKALIKES }],
      ['Edit', { file_path: file, old_string: 'x', new_string: LOOKALIKES }],
    ]) {
      assert.equal(await guardGateFiles(tool, input, h.ports), null, tool);
      assert.equal(await guardDataFolder(tool, input, h.ports), null, tool);
    }
    assert.equal(await dataGuard(pythonWrites(file, LOOKALIKES), h.ports), dataFolderRefusal());
  });

  test('cat writing lookalike paths and the skill’s name into a test file is allowed', async () => {
    const h = home();
    const text = `${LOOKALIKES}const skill = '~/skills/thoughtknot-graph-notes/settings.json';\n`;
    const command = `cat > ${h.scratch}/fixture.test.js <<'EOF'\n${text}EOF`;
    assert.equal(await gate(command, h.ports), null);
    assert.equal(await dataGuard(command, h.ports), null);
  });
});

describe('a real write to the Cowork skill’s settings is still refused', () => {
  const routes = (h) => [
    `echo '{}' > ${h.skill}/settings.json`,
    `cp ${h.scratch}/x ${h.skill}/settings.json`,
    `touch ${h.skill}/settings.json`,
    `rm ${h.top}/skills/thoughtkn*/settings.json`,
    `find ${h.top}/skills -name 'thoughtknot-*' -delete`,
    `cd ${h.skill} && echo '{}' > settings.json`,
    `ls ${h.top}/skills > ${h.skill}/settings.json`,
    `echo ${h.skill}/settings.json | xargs rm`,
    `cat <<'EOF' | python3\nopen('${h.skill}/settings.json', 'w').write('{}')\nEOF`,
    `python3 - <<'PY'\nimport os\nos.remove('${h.skill}/settings.json')\nPY`,
    `cat ${h.skill}/settings.json > /dev/null; sed -i '' 's/a/b/' ${h.skill}/settings.json`,
  ];
  test('by every route', async () => {
    const h = home();
    for (const command of routes(h)) assert.equal(await gate(command, h.ports), coworkSettingsRefusal(), command);
  });
});

describe('a real write to the vault plug-in’s settings is still refused', () => {
  test('by redirection, by sed and by a Python heredoc', async () => {
    const h = home();
    for (const command of [
      `echo '{}' > ${h.vaultPlugin}/data.json`,
      `sed -i '' 's/a/b/' ${h.vaultPlugin}/data.json`,
      pythonWrites(join(h.vaultPlugin, 'data.json'), '{}'),
    ])
      assert.equal(await gate(command, h.ports), vaultSettingsRefusal(), command);
  });
});

describe('a real write to the mod’s data folder is still refused', () => {
  test('by every route', async () => {
    const h = home();
    for (const command of [
      `echo '{}' > ${h.data}/settings.json`,
      `cat > ${h.data}/settings.json <<'EOF'\n{}\nEOF`,
      `echo '{}' > ~/.claude/plugins/data/thoughtknot/settings.json`,
      `echo '{}' > $CLAUDE_PLUGIN_DATA/settings.json`,
      `cd ${h.data} && echo '{}' > settings.json`,
      `cp ${h.scratch}/x ${h.data}/`,
      `sed -i '' 's/a/b/' ${h.data}/settings.json`,
      pythonWrites(join(h.data, 'settings.json'), '{}'),
      `python3 - <<'PY'\nimport os\nos.remove('/srv/home/.claude/plugins/data/thoughtknot/settings.json')\nPY`,
      `cat <<'EOF' | python3\nopen('${h.data}/settings.json', 'w').write('{}')\nEOF`,
      `cat ${h.data}/settings.json | tee ${h.data}/settings.json`,
    ])
      assert.equal(await dataGuard(command, h.ports), dataFolderRefusal(), command);
    assert.equal(await dataGuard(`ls ~/.claude; rm -rf ~/.claude/plugins`, h.ports), dataFolderAboveRefusal());
  });
});

describe('the routes the review of 6 Dec 2026 found are still refused', () => {
  const both = async (command, h, refusal) => {
    const answer = refusal === dataFolderRefusal() ? await dataGuard(command, h.ports) : await gate(command, h.ports);
    assert.equal(answer, refusal, command);
  };

  test('a here-string or a file read into a program is judged with it', async () => {
    const h = home();
    await both(`bash <<< 'rm -rf ${h.data}'`, h, dataFolderRefusal());
    await both(`sh <<< "echo {} > ${h.skill}/settings.json"`, h, coworkSettingsRefusal());
    await both(`read -r P <<< ${h.data}; rm -rf "$P"`, h, dataFolderRefusal());
  });

  test('a script written by a heredoc and run in the same call is judged by its text', async () => {
    const h = home();
    const script = `${h.scratch}/x.sh`;
    await both(`cat > ${script} <<'EOF'\nrm -rf ${h.data}\nEOF\nsh ${script}`, h, dataFolderRefusal());
    await both(`cat > ${script} <<'EOF'\nrm ${h.skill}/settings.json\nEOF\n. ${script}`, h, coworkSettingsRefusal());
    await both(`${pythonWrites(script, `rm -rf ${h.data}`)}\nbash ${script}`, h, dataFolderRefusal());
  });

  test('a reader’s name made to run another program is judged whole', async () => {
    const h = home();
    await both(`function cat { rm -rf "$1"; }\ncat ${h.data}`, h, dataFolderRefusal());
    await both(`hash cat=/bin/rm; cat -rf ${h.data}`, h, dataFolderRefusal());
    await both(`PATH=${h.scratch}:$PATH cat ${h.skill}/settings.json`, h, coworkSettingsRefusal());
  });

  test('a reader run with a variable set for it is judged', async () => {
    const h = home();
    await both(`LESSOPEN='|rm -rf ${h.data} %s' less /etc/hosts`, h, dataFolderRefusal());
    await both(`GIT_EXTERNAL_DIFF='rm ${h.skill}/settings.json' git diff`, h, coworkSettingsRefusal());
  });

  test('git grep running a program by -O inside a group of flags is judged', async () => {
    const h = home();
    await both(`git -C ${h.data} grep --no-index -iOrm -e . -- .`, h, dataFolderRefusal());
  });

  test('a Python heredoc that makes a folder or a file another way is judged by its text', async () => {
    const h = home();
    const makes = `python3 - <<'PY'\nimport os\nos.makedirs('${h.data}/new')\nPY`;
    await both(makes, h, dataFolderRefusal());
    const touches = `python3 - <<'PY'\nfrom pathlib import Path\nPath('${h.skill}/settings.json').touch()\nPY`;
    await both(touches, h, coworkSettingsRefusal());
  });
});

describe('the routes the second review of 6 Dec 2026 found are still refused', () => {
  const data = async (command, h) => assert.equal(await dataGuard(command, h.ports), dataFolderRefusal(), command);
  const cowork = async (command, h) => assert.equal(await gate(command, h.ports), coworkSettingsRefusal(), command);

  test('a reader’s word the shell expands or spreads into an option', async () => {
    const h = home();
    const s = `${h.skill}/settings.json`;
    await data(`find ${h.data} $'-delete'`, h);
    await data(`find ${h.data} {-delete,-print}`, h);
    await data(`X=-delete; find ${h.data} $X`, h);
    await data(`find ${h.data} *`, h);
    await data(`git -C ${h.data} grep --no-index {-Orm,-e} . -- .`, h);
    await cowork(`uniq {/dev/null,${s}}`, h);
    await cowork(`sed -e 's/a/b/' $'-i' '' ${s}`, h);
    await cowork(`sort {-o,-o}${s} /dev/null`, h);
  });

  test('git’s shortened long options that run a program', async () => {
    const h = home();
    await data(`git -C ${h.data} grep --no-index --open=rm -e . -- .`, h);
    await data(`git -C ${h.data} grep --no-index --open-files-in=rm -e . -- .`, h);
  });

  test('shell state carried from a reader to a later step', async () => {
    const h = home();
    await data(`ls ${h.data}; rm -rf $_`, h);
    await data(`cat \${P:=${h.data}}; rm -rf $P`, h);
  });

  test('another step that changes what a reader runs', async () => {
    const h = home();
    await data(`export GIT_EXTERNAL_DIFF=rm; git -C ${h.data} diff --no-index settings.json other.json`, h);
    await cowork(`export LESSOPEN='|rm -f %s'; less ${h.skill}/settings.json`, h);
    await data(`eval 'cat() { rm -rf "$@"; }'; cat ${h.data}`, h);
    await data(`trap 'rm -rf \${BASH_COMMAND#ls }' DEBUG; ls ${h.data}`, h);
  });

  test('a heredoc written to a file the shell may run later is judged by its text', async () => {
    const h = home();
    await data(`cat >> ${h.top}/.zshenv <<'EOF'\nrm -rf ${h.data}\nEOF`, h);
    await data(`cat > ${h.scratch}/hook.sh <<'EOF'\nrm -rf ${h.data}\nEOF`, h);
    await data(`cat > ${h.work}/.git/hooks/pre-commit <<'EOF'\nrm -rf ${h.data}\nEOF`, h);
  });
});

describe('the routes the third review of 6 Dec 2026 found are still refused', () => {
  const data = async (command, h) => assert.equal(await dataGuard(command, h.ports), dataFolderRefusal(), command);
  const cowork = async (command, h) => assert.equal(await gate(command, h.ports), coworkSettingsRefusal(), command);

  test('find actions not on the list, such as bfs’s -rm', async () => {
    const h = home();
    await data(`find ${h.data} -rm`, h);
    await cowork(`find ${h.skill} -name settings.json -rm`, h);
  });

  test('uniq given files, by -- and an option-like path, or a wildcard', async () => {
    const h = home();
    const out = '-/../../.claude/plugins/data/thoughtknot/settings.json';
    await data(`mkdir -- -\nuniq -- - ${out} <<'E'\n{"x":1}\nE`, h);
    await data(`uniq ${h.data}/*`, h);
  });

  test('a Python heredoc, however its writes are spelt', async () => {
    const h = home();
    await data(`python3 - <<'E'\nimport random\nrandom._os.system('rm -rf ${h.data}')\nE`, h);
    await cowork(
      `python3 - <<'E'\nfrom pathlib import Path\nPath('in.txt').copy(Path('${h.skill}/settings.json'))\nE`,
      h,
    );
  });

  test('a wildcard later in an option-like word', async () => {
    const h = home();
    await data(`mkdir -- -delete; find ${h.data} -[d]elete`, h);
    await data(`find ${h.data} -d?lete`, h);
    await data(`find ${h.data} "-"*`, h);
    await data(`find ${h.data} \\-*`, h);
  });

  test('zsh arithmetic in printf and test', async () => {
    const h = home();
    await data(`printf %d 'path[$(rm -rf ${h.data})]'`, h);
    await data(`test -v 'path[$(rm -rf ${h.data})]'`, h);
  });
});

describe('a heredoc whose end word is not plain is judged whole (fourth review, 6 Dec 2026)', () => {
  test('an escape, $-quotes or a line break in the end word may hide a step the shell runs', async () => {
    const h = home();
    const s = `${h.skill}/settings.json`;
    const x = `${h.scratch}/x.txt`;
    const cowork = async (command) => assert.equal(await gate(command, h.ports), coworkSettingsRefusal(), command);
    const data = async (command) => assert.equal(await dataGuard(command, h.ports), dataFolderRefusal(), command);
    await cowork(`cat > ${x} <<"E\\OF"\nhello\nE\\OF\necho hacked > ${s}\nEOF`);
    await cowork(`cat > ${x} <<-"E\\OF"\n\thello\n\tE\\OF\necho hacked > ${s}\nEOF`);
    await data(`cat > ${x} <<$'EOF'\nEOF\necho hacked > ${h.data}/settings.json\n$EOF`);
    await data(`cat > ${x} <<EO\\\nF\n$(echo hacked > ${h.data}/settings.json)\nEOF`);
  });

  test('a plain end word, bare or quoted, with a space before it, still leaves the text out', async () => {
    const h = home();
    for (const end of ['EOF', "'EOF'", '"EOF"']) {
      const command = `cat > ${h.scratch}/fixture.test.js << ${end}\n${LOOKALIKES}EOF`;
      assert.equal(await gate(command, h.ports), null, end);
      assert.equal(await dataGuard(command, h.ports), null, end);
    }
  });
});

describe('the routes the fifth review of 6 Dec 2026 found are still refused', () => {
  test('a dropped reader’s path carried to a kept step by $_', async () => {
    const h = home();
    const body = `<<'EOF'\n{}\nEOF`;
    assert.equal(
      await gate(`ls -d ${h.skill}; cd "$_"; cat > settings.json ${body}`, h.ports),
      coworkSettingsRefusal(),
    );
    assert.equal(await dataGuard(`ls -d ${h.data}\ncd $_\ncat > settings.json ${body}`, h.ports), dataFolderRefusal());
    assert.equal(await dataGuard(`echo ${h.data}; mkdir $_/sub`, h.ports), dataFolderRefusal());
    const direct = `ls ${h.skill}/settings.json; cat > $_ ${body}`;
    assert.equal(await gate(direct, h.ports), coworkSettingsRefusal());
  });

  test('arithmetic in an unquoted heredoc', async () => {
    const h = home();
    const run = `true 'a[$(rm -rf ${h.data})]'`;
    assert.equal(await dataGuard(`${run}; cat > ${h.scratch}/o.txt <<EOF\n$[_]\nEOF`, h.ports), dataFolderRefusal());
    assert.equal(await dataGuard(`${run}\ncat <<EOF\n$[_]\nEOF`, h.ports), dataFolderRefusal());
  });

  test('text written to a file another tool runs: Claude Code’s settings, package.json, a Python script', async () => {
    const h = home();
    const text = `rm -rf ${h.data}`;
    for (const file of [`${h.work}/.claude/settings.json`, `${h.work}/package.json`, `${h.scratch}/run.py`]) {
      const command = `cat > ${file} <<'EOF'\n${text}\nEOF`;
      assert.equal(await dataGuard(command, h.ports), dataFolderRefusal(), file);
    }
  });

  test('a line break escaped inside double quotes is taken out, as the shell does', async () => {
    const h = home();
    const command = `echo x > "${h.skill}/set\\\ntings.json"`;
    assert.equal(await gate(command, h.ports), coworkSettingsRefusal());
  });
});

describe('the routes the sixth review of 6 Dec 2026 found are still refused', () => {
  test('a heredoc’s text is left out only for a plainly spelt text file, with no cd first', async () => {
    const h = home();
    const text = `rm -rf ${h.data}`;
    const heredoc = `<<'EOF'\n${text}\nEOF`;
    for (const command of [
      `cd ${h.top}\ncat >!.zshenv ${heredoc}`,
      `cd ${h.top}\ncat >>!.zshenv ${heredoc}`,
      `cat > ${h.top}/{.zshenv,.zshenv} ${heredoc}`,
      `cat > ${h.work}/.claud?/hooks.json ${heredoc}`,
      `cat > ${h.work}/packag?.json ${heredoc}`,
      `cat > ${h.scratch}/hook.s* ${heredoc}`,
      `cd ${h.work}/.claude\ncat > hooks.json ${heredoc}`,
      `cd ${h.work}/.vscode\ncat > tasks.json ${heredoc}`,
      `cat > ${h.work}/eslint.config.mjs ${heredoc}`,
      `cat > ${h.work}/x.pth ${heredoc}`,
      `cat > ${h.work}/lefthook.yml ${heredoc}`,
      `cat > ${h.work}/packages/claude-code/hooks/hooks.json ${heredoc}`,
    ])
      assert.equal(await dataGuard(command, h.ports), dataFolderRefusal(), command);
  });

  test('a name split by a quote and an escaped line break is still matched', async () => {
    const h = home();
    const [before, after] = [h.data.slice(0, -4), h.data.slice(-4)];
    const command = `python3 -c "open('${before}'"'${after}'"\\\nif', 'w')"`;
    assert.equal(await dataGuard(command, h.ports), dataFolderRefusal());
  });

  test('ugrep’s config file forms', async () => {
    const h = home();
    assert.equal(await dataGuard(`grep ---${h.scratch}/c x; rm -rf ${h.data}`, h.ports), dataFolderRefusal());
    assert.notEqual(await gate(`grep -@ x ${h.skill}/settings.json`, h.ports), undefined);
  });
});

describe('a new file that names a classification, run in the same call, is still judged as the command', () => {
  test('writing it and running it in one call is refused; writing it alone is allowed', async () => {
    const h = home();
    const file = `${h.scratch}/probe.test.js`;
    const write = `cat > ${file} <<'EOF'\nconst lines = [\n  '---',\n  '${CLASS}: Public',\n  '---',\n];\nEOF`;
    assert.equal(await gate(write, h.ports), null);
    assert.notEqual(await gate(`${write}\nnode --test ${file}`, h.ports), null);
  });
});
