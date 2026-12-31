// The app window's way to the problem log (#3533) and to "Check my app" (#3534). It can put a report on the clipboard. It never
// answers with what the log says, so no assistant can read it here, not even one that acts as the window.
import { execFile } from 'node:child_process';
import { factsOf, toolShape } from './problem-log.mjs';
import { Refusal } from './schema.mjs';

export const faultText = (number, code = null) =>
  `Something went wrong in the app.${number ? ` (Problem ${number})` : ''}${code ? ` ${code}` : ''}`;

/** Notes a fault in a tool. Only the user's own window is told the number. */
export function noteToolFault(toolName, args, err, ctx) {
  const number = ctx?.problems?.record(toolShape(toolName, args), err);
  return faultText(ctx?.isAppWindow ? number : null, factsOf(err).code);
}

function putOnClipboard(text, { execFileImpl = execFile, platform = process.platform } = {}) {
  if (platform !== 'darwin') {
    throw new Refusal('unavailable', 'Copying from here needs a Mac. Open ThoughtKnot in the browser to copy it.');
  }
  return new Promise((resolve, reject) => {
    const env = { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' };
    const child = execFileImpl('/usr/bin/pbcopy', [], { timeout: 5000, env }, (err) =>
      err ? reject(new Refusal('unavailable', 'The report could not be copied. Try again.')) : resolve(),
    );
    child.stdin.on('error', () => {});
    child.stdin.end(text);
  });
}

export async function handleProblemTool(id, toolName, args, ctx) {
  if (toolName !== 'thoughtknot_problem') return null;
  if (!ctx.isAppWindow || !ctx.problems) throw new Refusal('forbidden', 'Only the app window can use this.');
  const answer = (text, structuredContent) => ({
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text }], structuredContent },
  });
  if (args.action === 'note') {
    const problem = ctx.problems.recordScreen(args.crash);
    return answer('Noted.', { problem });
  }
  if (args.action === 'check' && ctx.checkApp) return answer('Checked.', await ctx.checkApp());
  if (args.action !== 'copy') throw new Refusal('schema', 'action must be note, copy or check.');
  const report = ctx.problems.report(Number(args.number) || null);
  if (report) await putOnClipboard(report, ctx.clipboard);
  return answer(report ? 'Copied.' : 'No problems.', { copied: Boolean(report) });
}
