// Lines that an answer of a tool always ends with, so that they never tell that something was left out of this one.
export const COVERS = 'Covers the items this tool can read.';

/** What is not found may be there and not for this tool, so an error says it too. */
export function endWith(answer, line) {
  if (typeof answer?.error?.message === 'string') {
    return { ...answer, error: { ...answer.error, message: `${answer.error.message} ${line}` } };
  }
  const { content } = answer?.result ?? {};
  if (!Array.isArray(content)) return answer;
  return { ...answer, result: { ...answer.result, content: [...content, { type: 'text', text: line }] } };
}
