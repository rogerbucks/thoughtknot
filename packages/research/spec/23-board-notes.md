---
covers: "A board saved as a ThoughtKnot note, so Claude chat draws it as laid out and the vault keeps it. Trust words, classification and Obsidian records held back."
---

# Board notes: boards in Claude chat and the vault

A board can be saved as one plain Markdown note that ThoughtKnot's other hosts read. Claude chat draws it with every item where the person put it, and the Obsidian vault keeps the same note.

## What the note holds

- Front matter with `classification` (one plain label the person chooses), `tk-workspace` and `tk-made` (the date).
- A heading with the workspace name, then a section per board, each holding one gql block whose graph line is `// graph: <name> · BOARD`.
- Each master data item on the board is a `Card` at its saved place and size. Its text is its name, then its kind and trust status in words, such as `framework · not checked`. Its colour follows the status: official green, my link blue, anything else orange. The status is also a property.
- Each note is a `Sticky`. A note Claude wrote is cyan and carries `by: 'claude'`.
- Each group is a `Frame` round its members.
- Each relationship and each board link is a `CONNECTS` link with its label. A relationship that is not official says `(not checked)` in its label.
- Text is quoted as the graph notation writes it. Other control characters are dropped, so no text can end its line or the block.

## Rules

- Saving a board note writes nothing in the app. An item with no saved place gets one for the note only.
- A classification that is not one plain label (letters, digits, space, `.`, `_` or `-`, up to 40) is refused with a message. With none, the note has no classification, and Claude chat treats it as its strictest level.
- Obsidian records not yet cleared by the owner (spec 19), and notes and links tied to them, are left out. The note says how many. The vault sync keeps them, because they came from that vault and the note goes back there.
- The note is saved only through the platform's download, which the person starts. No outside service is called.
- The last classification used is remembered on this device only.

## Where it shows

- **Export:** a workspace, page or board container offers **Board note for Claude chat (.md)** with a classification box. A page with no board does not offer it.
- **Claude chat:** ThoughtKnot's MCP App draws a note's board with its `board` tool, through the same classification gate as every other note (the host's guide).
- **Obsidian:** the vault sync writes the same note for each workspace, using the same writer.

## Standards that apply

- CommonMark fenced code blocks and YAML front matter for the note.
- ThoughtKnot's board block (the core's board format) for the board itself; no exceptions.
