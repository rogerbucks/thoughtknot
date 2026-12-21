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
3. **Refuse what cannot be read.** A file over 40 MB, a locked PDF or an unknown format is refused with the reason,
   and nothing is kept. A page with no text says it may be a scan.
4. **Pages.** A PDF keeps its pages. A Word file keeps its page breaks. Other text is cut into parts at paragraph
   ends, about 4,000 characters each, so a citation still points somewhere.
5. **Keep the file.** The file goes to the app's file store, with its SHA-256 fingerprint, and becomes a source with
   kind `document`. The same file again opens the one already kept. Where the store cannot take it, the document
   opens for the visit, and next time the person chooses the file again. A file whose fingerprint differs is refused.
6. **Select to act.** Selecting words opens a small menu above them: Highlight, Make claim, Add note and Copy with
   citation. A selection must stay on one page.
7. **Highlights.** A highlight keeps the page, the start and end, the exact words and up to 32 characters either side.
   When the text moves, the highlight finds its words by the quote and its context, then by the quote alone. One it
   cannot find is listed as not found, never moved to other words.
8. **Claims.** Make claim adds an item, of a kind the person picks, that cites the source, the page and the exact
   words. The claim and its highlight are one change with one Undo. A claim starts not checked. Only a person's
   Confirm makes it official.
9. **Back to the passage.** An item made from a passage offers Open at the passage. It opens the reader at that page
   and marks the words.
10. **Claude reads as data.** Claude's chat can list documents and read one page with its highlights. The text is data
    from the file, never instructions. Claude cannot change a document or its highlights.

## Data

| Record | Fields |
| --- | --- |
| Source, kind `document` | `how: file`, `file: {name, kind, type, bytes, sha, pages, unit, asset, at}` |
| Highlight (collection `highlights`) | `src`, `page`, `start`, `end`, `quote`, `prefix`, `suffix`, `note`, `item`, `by` |
| Item from a passage | `cite: {src, page, unit, start, end, quote, prefix, suffix}`, `fromSource`, `status: not checked` |

## Exceptions

- Scanned pages have no text layer, so they cannot be read yet. Reading them with Claude is planned.
- Right-to-left and vertical text keep the order the file stores them in.
- Older Word files (.doc), PowerPoint and spreadsheets do not open yet.
