---
covers: "Citations in every export (numbered, author-date or footnotes) with a reference list; reference files; Word, PDF and PowerPoint files; diagrams as Mermaid text; links and provenance as linked data."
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
  - Numbered: IEEE, with `[1]` after the row, and Vancouver, with `(1)`. The reference list is in order of first use.
  - By author: APA 7 with `(Smith & Jones, 2024)`, Harvard with `(Smith and Jones, 2024)`, Chicago with
    `(Smith and Jones 2024)` and MLA 9 with `(Smith and Jones)`. The reference list is in alphabetical order. Two
    sources with the same author and year get `2024a` and `2024b`, in the mark and in the list. MLA has no year in its
    mark, so it adds the titles.
  - Footnotes: IEEE or Chicago. Each citation is a footnote, and the reference list is alphabetical. Word files get
    real footnotes. Markdown gets footnotes in the GitHub Flavored Markdown form. A web page links each mark to its
    note. Plain text, CSV, PDF and slides show `[1]` and list the notes.
  - None: no marks, and the plain list of sources as before.
- **Trust travels.** A retracted source says `[Retracted]`. A source nobody has checked says `[source not checked]`.
- **The reference list** replaces the plain list of sources, so a source appears once.

## Exporting and citing what is picked

- **Any selection.** With two or more things picked on a canvas, **Export or cite** opens the Export dialog for just
  those. A picked group stands for what is in it. Every format works, each with its citations and references.
- **What it holds.** The picked items, the relationships between them, the picked notes and, in Word and PDF, their
  pictures. The file is named after the first thing picked.
- **Its references alone.** **Copy references** shows the reference list in the chosen style, ready to paste. A person
  who shows no citations gets the IEEE form. The reference files hold only the sources that the selection cites.
- A section's export holds its notes too, as a page's does.

## Reference files

- **References (BibTeX, RIS, CSL-JSON)** saves one zip holding all three files for the workspace's sources. The zip is
  needed because the platform's downloads accept neither `.bib` nor `.ris`. **Copy BibTeX** shows the BibTeX to copy.
- BibTeX uses `@article` for a source with a DOI and `@misc` otherwise. Keys are author, year and the first long word
  of the title, made unique. Special characters are escaped. RIS uses `JOUR` or `ELEC` with CRLF line ends.

## Word, PDF and slides

- **Links work.** In a Word or PDF file, a web address in the text is a link. So is the name of an item that has a
  page on the web, and each address in the references and the footnotes. A link is blue and underlined. Only web
  addresses become links.
- **Pictures are in the file.** A page's Word and PDF files hold its pictures, sketches and drawings. One inside a note
  comes right after the note. One inside an item comes after the table. Pictures that stand on their own end their
  section. Each keeps its shape and carries its description for a screen reader. A picture that cannot be read, such as
  one on a website not allowed yet, stays as its name. Slides hold pictures too ([53](53-slides.md)).

- **Word (.docx)**, **PDF (.pdf)** and **Slides (.pptx)** sit in the Export dialog beside Markdown. They are built in
  the page from the same blocks as the other formats, so all formats say the same thing.
- **Word:** headings, paragraphs, bullet lists and tables with a header row that repeats on each page. A4 page.
  Citations in the footnotes style become Word footnotes.
- **Slides:** a title slide, then a slide per section with the section's rows as bullets. A section too long for one
  slide carries on over more slides marked "(cont.)", so nothing is cut. The text shrinks to fit when opened.
  A page's file has the slides its Slides view shows, with the person's own cuts ([53](53-slides.md)).
- Saving uses the downloads capability, as for the other formats. If saving is unavailable, the message says to open
  the app in a browser.

## PDF

- **PDF:** A4 pages with the title and page numbers in the footer. Tables are drawn as grids, with a shaded header
  row that repeats after a page break. The PDF is tagged, so a screen reader reads headings, lists and tables in
  order, with each header cell tied to its column. Pictures are figures with a description, and links are links. Page footers, borders and repeated headers are marked as
  decoration, so a screen reader skips them.
- **Every script shows.** The PDF embeds subsets of the Noto fonts, so Arabic, Hebrew, Indic scripts, Thai, Chinese,
  Korean and the rest draw correctly. Letters are joined and ordered by HarfBuzz, and right-to-left text follows the
  Unicode bidirectional algorithm. A line whose first letter is right to left is aligned right. Each run of
  right-to-left or joined text carries its real text too, so copying and reading aloud give the right words.
- **Fonts load on demand.** The fonts and the shaper sit beside the page in `pdf/`, about 26 MB, and load only when a
  PDF is saved. Nothing is fetched from another site. Only the fonts a document needs are loaded, and only the
  letters it uses are embedded. Characters no font covers, such as emoji, show as "?" and keep their real
  text. The save message says how many there were.
- **A pack anyone can check.** The pack is rebuilt from pinned sources, and `pdf-pack-sums.json` records the SHA-256
  of each file. The pack script writes nothing unless every file matches, so a publisher can check the upload.
- **A primary font.** `pdf-fonts.json` can name a primary font, with its files, SHA-256 and licence. It goes first,
  so it draws every character it has, and the Noto fonts draw the rest. Word and slides name it as the document
  font. They do not embed it, so a reader without it installed sees their own font. The font needs a record in
  `licences/bundled.json` with an allowed licence, or the tests fail. With no primary font, Word and slides use
  Calibri.
- **Fallback.** If the fonts cannot load, the app saves the basic PDF and the save message says so. The basic PDF uses
  the fonts every reader has built in, shows characters outside Western European letters as "?", and is not tagged.

## Diagrams as Mermaid text

- **Diagram (Mermaid)** in the Export dialog turns a page, section, selection or workspace into Mermaid text. GitHub,
  Obsidian and many other tools draw that text as a diagram. It can be copied, or saved as a Markdown file.
- **The diagrams.** Only those with something to show are offered:
  - Flowchart: each thing is a box, and each link an arrow with its label. Sections and groups are frames.
  - Mind map: the sections, what is in each, and the parts of each thing. A workspace goes by kind.
  - Timeline: things with a start, an end, a due date or a date of their own.
  - Tables: each table with its columns, and the link columns between them.
  - Two pies: how many of each kind, and how much is checked.
- **Trust shows.** An item and a relationship carry their trust label in the flowchart, so nothing looks checked that
  is not. An item carries it in the mind map too.
- **Any text is safe.** Quotation marks, brackets and other marks that Mermaid reads as code are written as character
  codes. They show as typed. A long text is cut, with an ellipsis.

## Links and provenance as linked data

- **Linked data (JSON-LD)** saves one `.json` file that other tools can read without knowing this app. It holds the
  things, their links, the sources, and the history of each.
- **History.** Each change is an activity with its time and who did it. It names the fields that changed, and the
  sources and things it used. A sign-off is an activity too. The file never holds what a field said before.
- **People have no names in it.** They are "Person 1" and "Person 2", with no account id. Claude is named as software.
- **Checked and unchecked stay apart.** Each link is a statement with its trust label. Only an official link is also
  a plain fact, so a tool that reads plain facts gets nothing unchecked.
- **Known words first.** "Maps to" uses the SKOS match for its strength. "Is part of", "references" and other common
  verbs use Dublin Core or SKOS. A verb with no known term keeps its own.
- A vocabulary's concepts have the same address here and in the SKOS file ([17](17-vocabularies.md)), so the two join.

## Privacy

- Every file and reference list is built from the export blocks, so it holds only what the viewer may export.
- Content from Obsidian that the owner has not cleared stays out, and so do the sources only it points to.
- Nothing is sent anywhere. The files are made in the page.

## Standards

- Word and slides: Office Open XML, ECMA-376 (WordprocessingML and PresentationML), in a zip with no compression.
- PDF: ISO 32000-1, tagged as PDF/UA-1 (ISO 14289-1): a structure tree, the document language, the title shown,
  and marked decoration. Fonts are embedded as CID fonts with a ToUnicode map. Text order follows Unicode UAX #9,
  and shaping follows OpenType as HarfBuzz does it. Exception: no
  validator runs in CI.
- Fonts: Noto Sans at a pinned Google Fonts commit, each file checked by its SHA-256 (`pdf-fonts.json`). Licensed
  under the SIL Open Font License 1.1, listed in THIRD_PARTY_NOTICES.md and `pdf/NOTICES.md`.
- References follow these guides, each for its own style:
  - IEEE Reference Guide, for numbered and footnotes.
  - Citing Medicine, by the US National Library of Medicine, for Vancouver.
  - APA 7th edition, and Cite Them Right for Harvard.
  - The Chicago Manual of Style, 18th edition, and the MLA Handbook, 9th edition.
- Diagrams: Mermaid 11 text, in the fenced block of GitHub Flavored Markdown.
- Linked data: W3C JSON-LD 1.1, with W3C PROV-O for history, W3C SKOS for matches and DCMI Metadata Terms for titles
  and dates. Exceptions: trust labels, changed fields and unknown verbs are this app's own terms. The file ends in
  `.json`, because the platform's downloads refuse `.jsonld`.
- Exceptions: titles are not in italics, because the same words go to plain text. Chicago footnotes give the full form
  each time. A place of publication is left out, because sources do not record one. In APA the URL stands in for a
  retrieval date.
- Reference files: BibTeX as used by BibLaTeX (`url`, `urldate`, `doi`), RIS as published by Clarivate,
  CSL-JSON as in the Citation Style Language 1.0.2 schema.

## Not yet

- Mermaid Gantt, Kanban, state, quadrant and requirement diagrams. Each would show only part of what a page holds.
- Slides made from derived notes (the slide recipe) in place of the full text.
- A bold face for Chinese, Korean, symbols and maths (shown as drawn bold).
- Italic titles in references, and page numbers in a citation.
