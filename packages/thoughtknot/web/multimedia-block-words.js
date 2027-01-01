// The words of photos, sounds, videos and files in a note (#3120), kept by key and ready to translate (#3470).

import { wordsFor } from './words.js';

/** What stands in the place of a private one, by its type. */
export const sayLocked = wordsFor('lockedMedia', {
  image: '🔒 Private image, not shown in research',
  audio: '🔒 Private audio, not shown in research',
  video: '🔒 Private video, not shown in research',
  file: '🔒 Private file, not shown in research',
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
