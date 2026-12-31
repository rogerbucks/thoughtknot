// Private notes are open in one workspace at a time (#3553). The box that opens them says what closes.
import { wordsFor } from './words.js';

const say = wordsFor('private-one-open', {
  one: 'This locks the private notes in {name}. What you typed there is kept.',
  noName: 'another workspace',
});

/** Puts the line under the title of the box. It asks each time, because another window can have opened them since. */
export async function sayWhatLocks({ doc, title, api }) {
  const line = title.parentElement.querySelector('.tk-what-locks') ?? doc.createElement('p');
  line.className = 'tk-what-locks muted';
  line.setAttribute('role', 'status');
  line.textContent = '';
  if (!line.isConnected) title.after(line);
  // Without an answer the server still asks the other windows to save.
  const answer = await api('/api/host/spaces', { skipAuthPrompt: true }).catch(() => null);
  const open = answer?.spaces?.find((one) => one.isPrivateOpen);
  line.textContent = open ? say('one', { name: open.name ?? say('noName') }) : '';
}
