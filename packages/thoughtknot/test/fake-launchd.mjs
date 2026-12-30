// A pretend Mac for the release tests. launchctl, plutil, ps and lsof are stand-ins, so nothing real is ever restarted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JOBS, launchdContext } from '../../../scripts/plugin-services.mjs';

const [WEB, BACKUP] = JOBS;
export const DEV = '/work/checkout';

/** A pretend Mac: plists are JSON files, and a web service from a folder in `broken` never starts listening. */
export function fakeMac(
  t,
  {
    off = [],
    busy = [],
    broken = [],
    webArgs,
    backupArgs,
    webEnv = {},
    jobArgs = {},
    plistExtra = {},
    inUse = () => [],
    onCall = () => {},
  } = {},
) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-services-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const agentsDir = path.join(tmp, 'LaunchAgents');
  fs.mkdirSync(agentsDir);
  const file = (job) => path.join(agentsDir, `${job.label}.plist`);
  const loaded = new Map();
  const calls = [];
  const load = (job) => loaded.set(job.label, JSON.parse(fs.readFileSync(file(job), 'utf8')).ProgramArguments);
  for (const job of JOBS) {
    const args = (job === WEB && webArgs) ||
      (job === BACKUP && backupArgs) ||
      jobArgs[job.name] || ['node', `${DEV}/${job.script}`, '--keep', '30'];
    const plist = {
      ...plistExtra,
      ProgramArguments: args,
      EnvironmentVariables: { SECRET: 'kept', ...(job === WEB && webEnv) },
    };
    fs.writeFileSync(file(job), JSON.stringify(plist), { mode: 0o600 });
    if (!off.includes(job)) load(job);
  }
  const fail = () => {
    throw new Error('exit 1');
  };
  const byLabel = (target) => JOBS.find((job) => target.endsWith(job.label));
  const launchctl = ([verb, target, plist]) => {
    const job = byLabel(plist ? path.basename(plist, '.plist') : target);
    if (verb !== 'print') calls.push(`${verb} ${job.name}`);
    onCall(verb, job);
    if (verb === 'bootstrap') return loaded.has(job.label) ? fail() : (load(job), '');
    if (!loaded.has(job.label)) return fail();
    if (verb === 'bootout') loaded.delete(job.label);
    const running = job === WEB || busy.includes(job);
    return verb === 'print' && running ? `\tstate = running\n\tpid = ${JOBS.indexOf(job) + 100}\n` : '';
  };
  const plutil = (args) => {
    const plist = JSON.parse(fs.readFileSync(args.at(-1), 'utf8'));
    if (args[0] === '-extract' && args[2] === 'raw')
      return args[1].split('.').reduce((at, key) => at[key], plist) ?? fail();
    if (args[0] === '-extract') return JSON.stringify(plist[args[1]]);
    if (args[0] === '-convert') return JSON.stringify(plist);
    const keys = args[1].split('.');
    const at = keys.slice(0, -1).reduce((node, key) => node[key], plist);
    at[keys.at(-1)] = args[2] === '-json' ? JSON.parse(args[3]) : args[3];
    fs.writeFileSync(args.at(-1), JSON.stringify(plist));
    return '';
  };
  // A launch script replaces itself with node, so `ps` shows the last command it runs.
  const webCommand = () => {
    const args = loaded.get(WEB.label);
    const script = args.find((arg) => arg.endsWith('.sh') && fs.existsSync(arg));
    return script ? /^exec (.*)$/m.exec(fs.readFileSync(script, 'utf8'))[1] : args.join(' ');
  };
  const listening = () => (broken.some((folder) => webCommand().includes(`${folder}/`)) ? fail() : 'node LISTEN');
  const lsof = (args) => (args[0] === '-t' ? [process.pid, ...inUse()].join('\n') : listening());
  // Without -ww, macOS cuts the command to 79 columns when nothing is a terminal.
  const ps = (args) => (args.includes('-ww') ? webCommand() : webCommand().slice(0, 79));
  const tools = { launchctl, plutil, ps, lsof };
  const ctx = launchdContext({ agentsDir, domain: 'gui/501', run: (cmd, args) => tools[cmd](args), sleep: () => {} });
  const release = (id) => {
    // As long as a real release folder, so a shortened `ps` line cannot show all of it.
    const dir = path.join(tmp, 'plugin-releases', 'releases', '0.10.0-20261230T135534Z-f049da102', id);
    for (const job of JOBS) {
      fs.mkdirSync(path.dirname(path.join(dir, job.script)), { recursive: true });
      fs.writeFileSync(path.join(dir, job.script), '');
    }
    return dir;
  };
  return { tmp, ctx, file, loaded, calls, release };
}

/** The set-up on the real Mac: launchd starts a script, which names the vault and then becomes the server. */
export function withLaunchScript(t, vaultLine, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-launch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'run_web.sh');
  const text = [
    '#!/bin/bash',
    `# was: exec node ${DEV}/${WEB.script}`,
    vaultLine,
    `exec node ${DEV}/${WEB.script}`,
    '',
  ];
  fs.writeFileSync(script, text.join('\n'), { mode: 0o750 });
  return { dir, script, before: text.join('\n'), mac: fakeMac(t, { webArgs: ['/bin/bash', script], ...options }) };
}
