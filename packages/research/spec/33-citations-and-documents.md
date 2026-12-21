---
covers: "Citations in every export (numbered, author-date or footnotes) with a reference list; reference files; Word, PDF and PowerPoint files."
---

# 33. Citations and document export

Research that leaves the app should say where each claim comes from. Every export can carry citations. It can also
be saved as a Word document, a PDF or a slide deck, as well as Markdown, a web page or a table.

## Citations

- **What gets a citation.** An exported row cites the sources behind it. For an element, that is its own link and
  the source links of the relationships that touch it. A relationship cites its source link. A board note cites its
  link. A finding cites the sources its research returned.
- **Which record.** A link that matches a source record cites that record, with its authors, date, publisher and DOI.
  A link with no source record still cites its address, named by its site.
- **Styles.** The person picks one in the Export dialog, and it is kept with their settings:
  - Numbered: `[1]` after the row, and a numbered reference list in order of first use. References follow IEEE.
  - Author-date: `(Smith & Jones, 2024)` after the row, and a reference list in alphabetical order. References
    follow APA 7. Two sources with the same author and year get `2024a` and `2024b`.
  - Footnotes: a footnote for each citation, and an alphabetical reference list. Word files get real footnotes.
    Markdown gets footnotes in the GitHub Flavored Markdown form. A web page links each mark to its note. Plain text,
    CSV, PDF and slides show `[1]` and list the notes.
  - None: no marks, and the plain list of sources as before.
- **Trust travels.** A retracted source says `[Retracted]`. A source nobody has checked says `[source not checked]`.
- **The reference list** replaces the plain list of sources, so a source appears once.

## Reference files

- **References (BibTeX, RIS, CSL-JSON)** saves one zip holding all three files for the workspace's sources. The zip is
  needed because the platform's downloads accept neither `.bib` nor `.ris`. **Copy BibTeX** shows the BibTeX to copy.
- BibTeX uses `@article` for a source with a DOI and `@misc` otherwise. Keys are author, year and the first long word
  of the title, made unique. Special characters are escaped. RIS uses `JOUR` or `ELEC` with CRLF line ends.

## Word, PDF and slides

- **Word (.docx)**, **PDF (.pdf)** and **Slides (.pptx)** sit in the Export dialog beside Markdown. They are built in
  the page from the same blocks as the other formats, so all formats say the same thing.
- **Word:** headings, paragraphs, bullet lists and tables with a header row that repeats on each page. A4 page.
  Citations in the footnotes style become Word footnotes.
- **PDF:** A4 pages with the title and page numbers in the footer. Each table row is a bullet: the first column in
  bold, the others after it. The PDF uses the fonts every reader has built in, so it stays small. Characters outside
  Western European letters show as "?", and the save message says how many there were.
- **Slides:** a title slide, then a slide per section with the section's rows as bullets. A section too long for one
  slide carries on over more slides marked "(cont.)", so nothing is cut. The text shrinks to fit when opened.
- Saving uses the downloads capability, as for the other formats. If saving is unavailable, the message says to open
  the app in a browser.

## Privacy

- Every file and reference list is built from the export blocks, so it holds only what the viewer may export.
- Content from Obsidian that the owner has not cleared stays out, and so do the sources only it points to.
- Nothing is sent anywhere. The files are made in the page.

## Standards

- Word and slides: Office Open XML, ECMA-376 (WordprocessingML and PresentationML), in a zip with no compression.
- PDF: ISO 32000-1 (PDF 1.4 features), the standard 14 fonts with WinAnsi encoding. Exception: no tagged PDF yet, so
  the PDF is not PDF/UA. Use the Word file where accessibility matters.
- References: IEEE Reference Guide (numbered and footnotes), APA 7th edition (author-date). Exception: the URL stands
  in for a retrieval date. BibTeX as used by BibLaTeX (`url`, `urldate`, `doi`), RIS as published by Clarivate,
  CSL-JSON as in the Citation Style Language 1.0.2 schema.

## Not yet

- Slides made from derived notes (the slide recipe) in place of the full text.
- Tables drawn as grids in the PDF, links in the PDF, and tagged PDF.
- Citations for a selection, and a style list beyond these three.
