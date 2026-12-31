# Language and region

The app works in the user's language and writes things the way they do. Requested by Roger, 31 December 2026 (#3465).
Lines marked **Proposed** are Claude's suggestions, and Roger can still change them.

**One rule above all:** a language or region changes only what is shown. It never changes what is stored, exported as
data, or compared by a test. Stored days stay `2026-12-31`, and stored numbers keep a full stop for decimals.

## If you write screen code

| To show | Use | Not |
|---|---|---|
| A stored day | `region().day('2026-12-31')` | `toLocaleDateString`, a list of month names |
| A date with a time | `region().moment(at)`, `.time(at)`, `.dayOfInstant(at)` | `toLocaleString` |
| A number, percentage or amount | `region().number(n)`, `.percent(n)`, `.money(n, 'AUD')` | a `$` in the text, `toFixed` |
| Months, or a week | `region().months()`, `.weekdays()` | Monday or Sunday as a fixed first day |
| Several names | `region().list(names)` | `join(' and ')` |
| A sorted list for a person | `.sort((a, b) => region().compare(a, b))` | `localeCompare` alone |
| Words | `say('found', { count })` | text built from pieces, or an `s` added for a plural |
| A side | `margin-inline-start`, `inset-inline-end`, `text-align: start` | `left` and `right`, except on a map or drawing |
| An arrow key, or an icon that points along the line | `keyIn()` and `isFromRight()` in `web/note-way.js`, and `:dir(rtl)` in the styles | `ArrowRight` for next, without asking which way it is read |

```js
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('timeline', {
  added: 'Added {when}',
  steps: { one: '{count} step', other: '{count} steps' },
});
say('steps', { count: 3 });
```

- Ask `region()` each time something is drawn. Don't keep it, because the user can change it.
- Keep a screen's words beside that screen, so builds do not meet in one file. A sentence is one entry, never two joined.
- Older scripts that are not modules use `window.__TK_REGION__.region()` and `window.__TK_WORDS__.wordsFor`.
- `test/region-and-words.test.mjs` stops a new file from writing dates or numbers by itself.
- Text that is written in `index.html` or `mcp-shell.html` gets a mark, such as `data-say="cancel"`, and its words go in
  `web/page-text.js`. `data-say-title`, `data-say-label` and `data-say-hint` are for a title, an `aria-label` and a
  placeholder. The page keeps the English, and `test/page-text.test.mjs` finds a text with no mark.
- A part that is made once and stays, such as a zoom bar, is named again when the language changes: give `words` as a
  function and call `rename()` on each draw.
- Names that come with the data, such as a kind of record, a status or a line of a calculation, stay English in the
  registries and on the server. `web/known-names.js` changes them when they are drawn, and a user's own name stays. A new
  one goes in that list too: `test/known-names.test.mjs` finds what is missing.
- `npm run lint` stops words that are not in a list, in every file of `web/` (`scripts/loose-words.mjs`, #3470).
- Ask for words each time something is drawn, not once when the file loads, because the user can change the language.
- Words that several screens share, such as "Untitled", are in `web/common-words.js`.
- Only what is shown is translated. A name that the app compares or looks for stays in English. A name that is
  the user's from then on, such as a new field, a moment or the name of a timeline, is made in the user's language and
  stays as it is when the language changes.
- Leave room: German and Finnish words can be 40% longer. Never fix the width of a button to its English words.

## What the user can set

It starts from the device, and each setting can be changed alone and put back to automatic.

| Setting | Automatic | Also |
|---|---|---|
| Language | the device's | 34 languages. The formats follow it at once; menus show UK English until it has words |
| Region | the device's | any |
| Dates | by region | day first, month first, year first |
| Clock | by region | 12 or 24 hours |
| Week starts | by region | Monday, Saturday, Sunday |
| Numbers | by region | `1,234.5`, `1.234,5`, `1 234,5`, `1’234.5` |
| Digits | by region | Western, Arabic, Persian, Devanagari, Bengali, Thai |
| Calendar | by region | Gregorian, Buddhist, Islamic, Persian, Hebrew, Japanese, Taiwanese |
| Units | by region | metric, US, UK |
| Money for a new field | by region | any currency |
| Time zone | the device's | any |

- An amount keeps its own currency. Nothing is ever converted.
- The date order changes dates in figures. In words, only English follows it, because other languages have one order.
- The app keeps a person's name as one piece of text, exactly as typed, so there is no name order to set.
- The settings are in **Settings › Language & Region** (`web/language-settings.js`), and are saved at once. They are kept
  beside the app's other settings on the computer (`language.json`), so the Antigravity app and the browser app share them.
  An assistant can't read or change them (#3467).
- A screen sends only the setting that was changed, so an older window never brings back what the other app changed.

## What the user types

Only the browser reads what is typed or pasted by the user's format (`web/note-typed.js`, #3468). It hands on the plain form,
which is all that the server, formulas and assistants know.

| Typed or pasted | Read as |
|---|---|
| `1.234,5` where the comma is for decimals | 1234.5 |
| `1.5` in that same place | Refused, with how to write it. A full stop there is for thousands, so nothing is guessed |
| `3/4/2027` | 3 April or 4 March, by the user's date order. `2026-12-31` is always read |
| `31/12/2569` with the Buddhist calendar | 31 December 2026 |
| `3 de abril de 2027`, or any date copied from the app | 3 April 2027. The one exception is a Hebrew date with its numbers in letters |
| `31/12/26` where the year comes first | 26 December 2031, and the app says so |
| `3 April 202`, `10:11:12`, `10-11 April` | Refused |
| `=ROUND([Cost]*1,5; 2)` | Where the comma is for decimals, a semicolon stands between values, as in spreadsheets. Commas of both kinds in one formula are refused |

- Something that means another thing in another country shows how it is read beside the box, before it is saved. After a
  paste, the message gives the first one, with Undo.
- Some places write money with other signs than numbers: in English in Germany, `€1,234.50` beside `1.234,5`. Money boxes
  use the money signs, and an amount that could be either shows how it is read.
- An open box shows the user's own decimal sign and no thousands. One that is opened and left alone is not saved.
- The browser's own date box follows the browser. When the app is set another way, the date stands beside it in words.
- A new table that is pasted is read in the same way (`web/new-table-paste.js`). A column that can't all be read as one
  kind stays text, and so does one with codes such as `0412`.
- CSV files stay in the plain form.

## Telling an AI

One switch, off until the user turns it on (#3469, `src/language-settings.mjs`). A short note then comes after each
answer that an assistant gets, and before what the local AI is asked. Settings shows its exact words:

> How the user writes: Australian English, unless they use another language. In text, write dates as 31/12/2026, times as
> 5:05 pm, numbers as 1,234.5 and money as $1,234.50 (AUD). Use metric units. Weeks start on Monday. In tool fields, keep
> dates as 2026-12-31 and numbers plain.

- It holds the language and formats only: no name, no address and no note content. The language can hint at a country.
- A calendar with other years is named beside its date, so 1405 or 2569 is not taken for an ordinary year.
- Automatic parts of the note follow the device that Settings was last opened on. Only opening Settings or changing one
  updates it, so what is shown is what is sent, and opening the app on a phone changes nothing.
- The time zone says more about where someone is, so it has its own switch, also off.
- An outside research connection never gets the note.

## Direction

- Notes: [note-page.md](note-page.md), "Which way it reads" (#3454).
- The app's own menus and panels mirror for a right-to-left language (#3471). Maps, drawings, charts and the timeline keep
  their places, because those are coordinates.

## Translations

- `en-XA` is a test language with longer, marked words. `ar-XB` is the same from the right. A word that looks normal in one
  of them is not in a list yet.
- A missing word shows in English, never as a key.
- The files are `packages/thoughtknot/translations/de.json` and the like, made by AI, with the
  [key words](key-words.md) chosen first (#3472). `checkedOn` is the day a fluent speaker finished checking the language in
  the app. While it is empty, Settings calls the language a draft.
- Each entry holds a mark of the English that it was made from. When the English changes, that text is in English again
  until it is translated, so a change of words needs no work in these files and breaks no build.
- `node scripts/translations.mjs todo de` lists what is missing, `add de words.json` adds it, and `state` counts.
- The app asks for one language's words through the settings route, and keeps them in the browser for the next start.
- Chinese in Simplified (`zh-Hans`) and Traditional (`zh-Hant`) are two languages here. Neither stands in for the other.
