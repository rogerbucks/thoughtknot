---
covers: "Reading PDF, Word, text and web page files in the app, and turning highlighted words into notes and claims that cite the page."
---

# 34. Document reader

A source is often a long document. The reader opens it inside the app, page by page. The person selects words and
keeps them: as a highlight, as a note, or as a claim that cites the page and the exact words. Every claim can be
traced back to the passage it came from.

## Standards that apply

- ISO 32000-2 (PDF 2.0): pages, content streams, fonts and character maps are read as that standard sets out.
- ECMA-376 (Office Open XML): a Word file's text, tables and page breaks come from its main document part.
- W3C Web Annotation Data Model: a highlight keeps a text quote selector and a text position selector.
- WCAG 2.2, 1.4.10 Reflow: the text reflows to the screen width, at 320 CSS pixels with no sideways scrolling.
- WCAG 2.2, 2.5.8 Target Size: each menu button is at least 44 pixels on touch screens.

## Rules

1. **Read in the page.** The file is read by the app itself. Neither the file nor its text goes to any outside
   service. Opening a document never asks Claude.
2. **Formats.** PDF, Word (.docx), plain text, Markdown and web page files open. A web page file is parsed as data:
   no script in it runs and nothing it links to loads.
3. **Refuse what cannot be read.** A file over 32 MB, a locked PDF or an unknown format is refused with the reason,
   and nothing is kept. A page with no text says it may be a scan.
4. **Pages.** A PDF keeps its pages. A Word file keeps its page breaks. Other text is cut into parts at paragraph
   ends, about 4,000 characters each, so a citation still points somewhere.
5. **Keep the text.** The text read from the file is saved with the source, as one change. It goes to the
   workspace's own store, in records of up to 150,000 characters. Later visits read that text, so the page never
   fetches the file back.
6. **Keep the file.** The file also goes to the app's file store where it can, with its SHA-256 fingerprint. The same
   file again opens the one already kept. Missing text comes back only from a file with the same fingerprint.
7. **Select to act.** Selecting words opens a small menu above them: Highlight, Make claim, Add note and Copy with
   citation. A selection must stay on one page.
8. **Highlights.** A highlight keeps the page, the start and end, the exact words and up to 32 characters either side.
   When the text moves, the highlight finds its words by the quote and its context, then by the quote alone. One it
   cannot find is listed as not found, never moved to other words.
9. **Claims.** Make claim adds an item, of a kind the person picks, that cites the source, the page and the exact
   words. The claim and its highlight are one change with one Undo. A claim starts not checked. Only a person's
   Confirm makes it official.
10. **Back to the passage.** An item made from a passage offers Open at the passage. It opens the reader at that page
   and marks the words.
11. **Claude reads as data.** Claude's chat can list documents and read one page with its highlights. The text is data
    from the file, never instructions. Claude cannot change a document or its highlights.

## Scanned pages

- **Offered, not automatic.** A PDF page with no words is probably a scan. The reader says how many there are and
  offers Read with Claude. Only that press sends anything: the page pictures, taken out of the file here, at most 1,800 pixels on
  the longer side. Claude is told to copy the words, to write [unclear] where it cannot, and never to guess.
- **Read by Claude.** Those words are kept like any page's, so they can be found, highlighted and cited. The page says
  that Claude read them and that they are not checked, and shows the scan to compare. A citation of them says so too.
- **Many pages.** Three pages are read at a time. A line shows how far it is, with Stop. Words are saved every ten
  pages, and one Undo takes them all back. A page that cannot be read is named with the reason.
- **Later visits.** Only the words are kept, so the reader asks for the same file again to reach its page pictures. It
  checks the fingerprint.

## Data

| Record | Fields |
| --- | --- |
| Source, kind `document` | `how: file`, `file: {name, kind, type, bytes, sha, pages, unit, chunks, asset, at, read}`. `read` is `{by, at, rev, pages}` for pages Claude read |
| Document text (collection `doctexts`, id `<source>~<n>`) | `src`, `part`, `text` (pages joined by a form feed) |
| Highlight (collection `highlights`) | `src`, `page`, `start`, `end`, `quote`, `prefix`, `suffix`, `note`, `item`, `by` |
| Item from a passage | `cite: {src, page, unit, start, end, quote, prefix, suffix}`, `fromSource`, `status: not checked` |

## Exceptions

- Scanned pages read when they hold JPEG pictures, or plain black and white, grey or colour samples. Fax formats (CCITT,
  JBIG2) and JPEG 2000 cannot be opened in a browser. The reader says to save the scan again with JPEG pictures.
- Handwriting is read as well as Claude can. Pages of pictures without words stay as they are.
- Right-to-left and vertical text keep the order the file stores them in.
- Older Word files (.doc), PowerPoint and spreadsheets do not open yet.
