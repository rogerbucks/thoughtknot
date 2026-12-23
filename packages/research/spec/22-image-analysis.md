---
covers: "Analysing an image for its likely sentiment, layout, words, things, data and palette, as not-checked properties the person confirms."
---

# What a picture holds

An image on a board can be analysed. The analysis finds its likely sentiment and where its parts sit. It also finds the
words, things and data it holds, and its colour palette. Each finding is saved as a property of the image, marked not
checked, with where it came from. Only the person's Confirm makes a finding official.

## Analysing

- **Where.** Analyse picture in an image's Focus (see 05), and in the image's context menu. Analyse again once there are
  findings.
- **What is sent.** The picture as shown on the board (cropped), drawn on a canvas at most 1,024 pixels on its longer
  side, as one PNG. Nothing else from the board goes with it. The page cannot read a picture linked from another site.
  So such a picture is neither sent nor counted, and the person is told to upload it instead.
- **What Claude is asked.** One JSON object, with these keys:
  - `sentiment`: a label (positive, negative, neutral or mixed), a tone, a confidence (low, medium or high) and why.
  - `elements`: up to 12 parts, each with a name, where it sits in plain words, and a box in per cent.
  - `relations`: up to 12 sentences on where parts sit relative to each other.
  - `text`: every word exactly as written. `objects`: things shown. `data`: facts, numbers or chart values.
  - Claude is told not to guess, judge people or name real people from their faces.
- **Palette.** The page counts it from the pixels, not Claude. Colours are grouped at 4 bits a channel. Near ones
  merge when their distance is under 48. Up to six are kept, each with a share of at least 1 per cent, as `#rrggbb N%`.
- **Without Claude**, or where it cannot see pictures, only the palette is saved, and the person is told why.

## Many pictures at once

- **Where.** Analyse all pictures here, in the menu of any picture on a canvas that holds more than one. The search box
  also offers it for the open canvas and for the whole workspace.
- **Which ones.** Pictures with no findings, and those that changed since they were read. A linked picture whose
  website is not allowed yet is left out.
- **While it runs.** Two pictures are read at a time. A line shows how far it is, with Stop. After Stop, the pictures
  under way finish, and what was read stays.
- **At the end** one line says how many were read, and why any failed. One Undo takes back every finding it saved.

## Using what was found

- **Use as description**, beside the words found, makes them the picture's description (its alt text). When there is a description already, the button says Add to description, and the words go after it. They never replace what the person wrote, saved or not. A description that has the words already stays as it is.
- **Make notes**, beside the data found, makes one note for each line. "Revenue 2025: 4.2" becomes a note named "Revenue 2025" with the property `value: 4.2`. A line with no such split is a name alone. A second line with the same label keeps its whole line as its name.
- The notes stand in a column under the picture, on the same canvas, or in the next free column beside it.
- Each is not checked, by Claude unless the person wrote the finding, and its note says which picture it was read from. `fromImage` holds the picture's id.
- A line whose name a note here already has makes no copy. The message names those.
- A picture held back from Obsidian passes that on to its notes (spec/19).
- Both happen at once, as one change with one Undo.

## Findings as properties

- Findings are saved on the image record as `props`: sentiment, layout, relations, text, objects, data and palette.
- `propInfo` holds, for each key, its `status` (not checked, my link or official) and `by` (claude, page or you).
  It also holds `how`, `at` and `pic`, a fingerprint of the picture and crop it was read from.
- Sentiment also keeps `sure` and `why`. Layout boxes go in `layoutBoxes`.
- **Confirm** sets a finding official, with `confirmedBy` and `confirmedAt`. **Edit** saves the person's own words as
  `my link`, by you. **Remove** takes the finding off. Each has Undo, shown inside the Focus dialog while it is open.
- **Analyse again** replaces only findings still not checked. Confirmed and edited findings stay as the person set them,
  and the result names them.
- **A changed picture.** When the picture or its crop changes, findings read from the old one say "picture changed
  since", and Focus suggests analysing again.
- **Show layout boxes** draws each named part over the Focus preview.
- Claude's board view (`get_board`) lists each image's findings with their status, so Claude can tell checked from not.

## Integrity and security

- One `patch` of the image per analysis or action, checked like any record (spec/12). Writes after Claude's answer run
  as AI writes (`asSrc('ai')`), and nothing Claude returns can set a status: keys it was not asked for are ignored.
- Claude's answer is data. Labels and confidence come from fixed lists. Strings are cut to 200 characters (text to
  4,000), lists to 30 entries, and boxes to numbers within 0 to 100. Everything is shown with `textContent`, never as
  HTML.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Trust labels and confirmation: spec/03. Exceptions: none.
- Text alternatives: WCAG 2.2 1.1.1. The words found in a picture can become its description, on the person's press,
  but never replace the person's own alt text.
- Colours: CSS Color 4 hex notation (`#rrggbb`) in sRGB. Exception: shares are of opaque pixels only.
