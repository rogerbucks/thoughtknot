// The one line in a note's text that stands for something shown there (#3459): a note, or a table, board or chart of what
// is in it. It names the original by its id and says how to show it. It never holds a title or a value.

export const EMBED_VIEWS = ['card', 'table', 'board', 'calendar', 'chart', 'map'];
const WHOLE = /^\[[^[\]\n]*\]\(tk:note\/([A-Za-z0-9_.:-]+)\?as=([a-z]+)\)$/;

/** What a line stands for, or null when it is ordinary text. An id or a view that is not known leaves it as text. */
export function readEmbed(line) {
  const [, id, as] = WHOLE.exec(String(line ?? '').trim()) ?? [];
  return id && EMBED_VIEWS.includes(as) ? { id, as } : null;
}

/** The line for a place. An older version of the app, or another program, shows it as it is. */
export function writeEmbed({ id, as }) {
  const line = `[Shown here: ${as}](tk:note/${id}?as=${as})`;
  if (!readEmbed(line)) throw new Error("This can't be shown inside a note.");
  return line;
}
