# What a picture holds

An image on a board can be analysed for its likely sentiment, where its parts sit, the words, things and data it holds,
and its colour palette. Each finding is saved as a property of the image, marked not checked, with where it came from.
Only the person's Confirm makes a finding official.

## Analysing

- **Where.** Analyse picture in an image's Focus (see 05), and in the image's context menu. Analyse again once there are
  findings.
- **What is sent.** The picture as shown on the board (cropped), drawn on a canvas at most 1,024 pixels on its longer
  side, as one PNG. Nothing else from the board goes with it. A picture linked from another site cannot be read by the
  page, so it is neither sent nor counted; the person is told to upload it instead.
- **What Claude is asked.** One JSON object: `sentiment` {label: positive, negative, neutral or mixed; tone; confidence:
  low, medium or high; why}, up to 12 `elements` {name, where in plain words, box [left, top, width, height] in per cent},
  up to 12 `relations` (where parts sit relative to each other), `text` (every word exactly as written), `objects` and
  `data` (facts, numbers or chart values with their labels). Claude is told not to guess, judge people or name real
  people from their faces.
- **Palette.** Counted in the page from the pixels, not by Claude: colours grouped (4 bits a channel), near ones merged
  (distance under 48), up to six with a share of at least 1 per cent, each as `#rrggbb N%`.
- **Without Claude**, or where it cannot see pictures, only the palette is saved, and the person is told why.

## Findings as properties

- Saved on the image record as `props` (sentiment, layout, relations, text, objects, data, palette), with `propInfo` per
  key: `status` (not checked, my link or official), `by` (claude, page or you), `how`, `at`, `pic` (a fingerprint of the
  picture and crop it was read from), and for sentiment `sure` and `why`. Layout boxes go in `layoutBoxes`.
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
- Claude's answer is data: labels and confidence from fixed lists, strings cut to length (200 characters, text 4,000),
  lists to 30, boxes to numbers within 0 to 100. Everything is shown with `textContent`, never as HTML.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Trust labels and confirmation: spec/03. Exceptions: none.
- Text alternatives: WCAG 2.2 1.1.1. The words found in a picture help write its description, but never replace the
  person's own alt text.
- Colours: CSS Color 4 hex notation (`#rrggbb`) in sRGB. Exception: shares are of opaque pixels only.
