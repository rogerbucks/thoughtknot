// What the watcher job is given on the command line, and how it reports there.
import os from 'node:os';
import path from 'node:path';
import { Refusal } from './schema.mjs';

export function parseWatcherCliArgs(argv) {
  const opts = {
    configDir: path.join(os.homedir(), '.config', 'thoughtknot'),
    vault: '',
    zone: 'research',
    watcherId: null,
    once: false,
    daemon: false,
    force: false,
    pollSeconds: 60,
    launchdPlist: false,
    intervalSeconds: 300,
    json: false,
    quiet: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--config-dir') opts.configDir = argv[++i];
    else if (a === '--vault') opts.vault = argv[++i];
    else if (a === '--zone') opts.zone = argv[++i];
    else if (a === '--watcher') opts.watcherId = argv[++i];
    else if (a === '--once') opts.once = true;
    else if (a === '--daemon') opts.daemon = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--poll-seconds') opts.pollSeconds = Number(argv[++i]);
    else if (a === '--launchd-plist') opts.launchdPlist = true;
    else if (a === '--interval-seconds') opts.intervalSeconds = Number(argv[++i]);
    else if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Refusal('schema', `Unknown option: ${a}`);
  }
  return opts;
}

export function printReport({ status, exitCode, summary, nextSteps }) {
  console.log('\n=== SCRIPT REPORT ===');
  console.log(`Status: ${status} (exit ${exitCode})`);
  console.log(`Summary: ${summary}`);
  console.log(`Consider next (for Sara): ${nextSteps}`);
}
