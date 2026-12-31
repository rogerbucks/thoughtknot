// Asks macOS about ThoughtKnot's own background jobs (#3534). It only reads: nothing here starts or stops a job.
import { execFile } from 'node:child_process';

const LABELS = Object.freeze({
  web: 'com.thoughtknot.studio-pwa',
  backup: 'com.thoughtknot.backup',
  watchers: 'com.thoughtknot.watchers',
});

const valueOf = (args, names) => {
  for (const [i, arg] of args.entries()) {
    if (names.includes(arg)) return args[i + 1] ?? '';
    const name = names.find((one) => arg.startsWith(`${one}=`));
    if (name) return arg.slice(name.length + 1);
  }
  return '';
};

/** What `launchctl print` says about a job that is on. */
export function readPrinted(text) {
  const block = /^\s*arguments = \{\n([\s\S]*?)^\s*\}/m.exec(text)?.[1] ?? '';
  const args = block
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const exit = /^\s*last exit code = (\d+)/m.exec(text)?.[1];
  return {
    isOn: true,
    isRunning: /^\s*pid = \d+/m.test(text),
    hasFailed: exit !== undefined && exit !== '0',
    vaultRoot: valueOf(args, ['--vault']),
    backupRoot: valueOf(args, ['--backup-root', '--backup-dir']),
  };
}

/** `{ isOn: false }` for a job that is off or was never set up, and null when this computer can't say. */
export function readJob(
  name,
  { platform = process.platform, uid = process.getuid?.() ?? 0, execFileImpl = execFile } = {},
) {
  if (platform !== 'darwin') return Promise.resolve(null);
  return new Promise((resolve) => {
    const opts = { timeout: 5000, encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } };
    execFileImpl('/bin/launchctl', ['print', `gui/${uid}/${LABELS[name]}`], opts, (err, text) => {
      if (!err) resolve(readPrinted(String(text)));
      // launchctl ends with a number of its own for a job it doesn't know. Anything else is a failure to ask.
      else resolve(typeof err.code === 'number' ? { isOn: false } : null);
    });
  });
}
