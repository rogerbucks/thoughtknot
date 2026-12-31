/** Whether the user turned the keys of one letter or sign off. `app-shortcuts.js` puts it on the page. */
export const areLettersOff = (doc) => doc?.documentElement?.dataset?.letterKeys === 'off';
