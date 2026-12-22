---
covers: "Notes edited as they look, Markdown kept as the stored form, and what keeps it safe."
---

# WYSIWYG note editing

Notes are stored as Markdown. While a note is edited in place, the Markdown shows formatted and is edited as it looks.

## Editing a note in place

- **Opening.** Double-click a note, or select it and press Enter or F2. The note's Markdown shows formatted: headings, bold, italic, strikethrough, inline code, code blocks, links, bulleted, numbered and task lists, quotes, rules and tables. The box grows to at least 320 wide, and taller as the text grows.
- **Toolbar.** Bold, Italic, Strikethrough, Code and Link format text. Heading, Paragraph, Bulleted list, Numbered list and Quote set the line. Insert table, and add or delete a row or a column. Each button names its action for screen readers.
- **Keys.** Ctrl or Cmd with B, I or K: bold, italic, link. At the start of a line, a space after `#` to `######` makes a heading. A space after `-`, `1.` or `>` makes a list or a quote. In a table, Tab and Shift+Tab move between cells, and Tab in the last cell adds a row.
- **Saving.** Ctrl or Cmd+Enter, Escape or clicking away saves, so no typed words are lost. Undo takes the change back. The edited page is turned back into Markdown and saved as the note's text.
- **An unchanged note is not saved.** If the Markdown the editor would save equals the Markdown it opened with, in the editor's own form, nothing is written. So a note whose Markdown was written another way keeps its text exactly.
- **Board display.** A note on the board shows its Markdown as plain lines, without `**` or `#` marks. List items keep a bullet or number. A table row shows its cells joined by a dot.
- **The note dialog** (a single click on a note, or Add note) edits with the same surface and toolbar. Save, Cancel and Ctrl or Cmd+Enter work as in any form. An empty new note shows the form's hint as a placeholder. A dialog saved without a change keeps the note's text exactly.
- **Table and list views** show a note's Markdown formatted, as on the board's editor. Links there show their address on hover and are not followed.
- **The page outline** shows a note's first line as plain text, without Markdown marks.
- Item names and group labels keep the one-line field: they are names, not Markdown.

## The Markdown kept

- GitHub Flavored Markdown, with one exception: a single line break inside a paragraph is kept as a line break, as in GitHub comments. Plain notes written before this editor therefore look and save the same.
- The editor writes one form: `-` bullets, `**` bold, `*` italic and `~~` strikethrough. Code blocks are fenced and rules are `---`. A table's delimiter row keeps each column's alignment. Characters that would otherwise start formatting are escaped with a backslash.
- Anything the editor cannot express in Markdown (colours, fonts, images, other tags) is dropped on save, and its text is kept.

## Safety

Text from the data is never HTML (spec/12, no markup from data and safe links). These rules carry that out for the editor.

- Markdown is turned into page elements one by one, and all text is set as text. No text from the data is ever parsed as HTML, so a note holding `<script>` or `<img onerror>` shows those characters.
- A link keeps its address only when it starts with `https://`, `http://` or `mailto:`. Any other address (`javascript:`, `data:`) shows as plain text without a link. In the editor a link shows its address on hover and is never followed.
- A paste uses only the plain text on the clipboard and reads it as Markdown. HTML on the clipboard is ignored, and so is a drop.
- While the editor has focus, board keys (arrows, Enter, Delete) do nothing.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Markdown: GitHub Flavored Markdown Spec 0.29-gfm. Exception: a single newline is a hard line break, as above. Not supported: reference links, footnotes, raw HTML and images.
- Editing surface: WAI-ARIA 1.2 `textbox` with `aria-multiline`, and a `toolbar` for the buttons. Keyboard: WCAG 2.2 2.1.1, as above.
- Untrusted text: OWASP Cross Site Scripting Prevention Cheat Sheet, safe sinks only (`textContent`, `setAttribute` for vetted link addresses).
