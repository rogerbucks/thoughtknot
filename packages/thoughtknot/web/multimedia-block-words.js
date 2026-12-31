// The words of photos, sounds, videos and files in a note (#3120), kept by key and ready to translate (#3470).

import { wordsFor } from './words.js';

/** What stands in the place of a private one, by its type. */
export const sayLocked = wordsFor('lockedMedia', {
  image: '🔒 Tier 1 private image hidden in Tier 2 view',
  audio: '🔒 Tier 1 private audio hidden in Tier 2 view',
  video: '🔒 Tier 1 private video hidden in Tier 2 view',
  file: '🔒 Tier 1 private file hidden in Tier 2 view',
});

export const say = wordsFor('mediaBlocks', {
  save: 'Save this file',
  image: 'Image',
  audio: 'Audio',
  video: 'Video',
  onlyName: 'Only the name was kept, not the file. Keep your original.',
  elsewhere: 'It opens in ThoughtKnot itself, not beside an assistant.',
  attachment: 'Attachment',
  kb: '{size} KB',
  picture: 'Embedded image',
  aPhoto: 'a photo',
  cantShow: "This browser can't show {name}.",
  notFound: "This photo can't be found: {name}",
  saveIt: 'Save it',
});
