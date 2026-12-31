// Puts a failed background job in the problem log (#3534), so that nobody has to look for it in a file of its own.
import { getRuntimeInfo, resolveConfigDir } from './mcp-html.mjs';
import { createProblemLog } from './problem-log.mjs';

/** `part` is the job: 'backup' or 'watchers'. */
export const openJobLog = (part, configDir = '') =>
  createProblemLog({
    part,
    configDir: configDir || resolveConfigDir(),
    runtime: getRuntimeInfo({ devMode: process.env.THOUGHTKNOT_DEV === '1' }),
  });

/** For a job that stops by an error. `argv` can name the settings folder. */
export function noteJobFailure(part, doing, err, argv = process.argv) {
  const at = argv.indexOf('--config-dir');
  openJobLog(part, at >= 0 ? argv[at + 1] : '').record(doing, err);
}
