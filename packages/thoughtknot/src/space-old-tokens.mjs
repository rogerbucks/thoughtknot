// The outside assistants from before there were workspaces (#3553, step 9). Those that could suggest notes still can without
// a card, until the user says for each one whether that stays so. They are asked once, on a card.
import { Refusal } from './schema.mjs';
import { markOfToken, withOldToken } from './space-access.mjs';

const lineIn = (list) => list.connections.find(({ kind }) => kind === 'outside');

function allGood(externalTokens) {
  try {
    return externalTokens.allGood();
  } catch (err) {
    // Their file can't be read, so none of them works, and there is nothing to ask.
    if (err instanceof Refusal) return [];
    throw err;
  }
}

/** The name of the one with this mark, or null when it doesn't work any more. */
export const nameOfOldToken = (externalTokens, mark) =>
  allGood(externalTokens).find((one) => markOfToken(one) === mark)?.record.clientId ?? null;

/** Those that work now and may suggest notes. `answer` is 'keep', 'ask', or null while the user has not said. */
function read(externalTokens, list) {
  const line = lineIn(list);
  if (!line?.isOn || line.spaces.length === 0) return [];
  const answerOf = (mark) => {
    if (!line.before.includes(mark)) return 'ask';
    return line.kept?.includes(mark) ? 'keep' : null;
  };
  return allGood(externalTokens)
    .filter(({ record }) => record.scopeConfig.allowPropose)
    .map((one) => {
      const mark = markOfToken(one);
      return { id: one.record.id, name: one.record.clientId, mark, answer: answerOf(mark) };
    });
}

/** For the screens, with the workspace that they are in. */
export const oldTokens = (externalTokens, list) => ({
  id: lineIn(list)?.id ?? null,
  code: lineIn(list)?.spaces[0] ?? null,
  tokens: read(externalTokens, list).map(({ id, name, answer }) => ({ id, name, answer })),
});

/** A question for each one that the user has not said anything about. */
export function openOldTokens(externalTokens, list) {
  const { code, tokens } = oldTokens(externalTokens, list);
  return tokens.filter(({ answer }) => answer === null).map(() => ({ code }));
}

/**
 * What the user said about one: 'keep', 'ask' for a card each time, or 'off'. None of them gives it more than it has, so
 * nobody is asked who they are.
 */
export function sayOldToken({ externalTokens, change }, list, { token, answer }) {
  const one = read(externalTokens, list).find(({ id }) => id === token);
  if (!one) throw new Refusal('not_found', 'This connection is not there any more.');
  if (answer === 'off') {
    externalTokens.revokeToken(token);
    return list;
  }
  return change((now) => withOldToken(now, lineIn(now)?.id, one.mark, answer));
}
