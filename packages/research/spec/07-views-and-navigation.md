# Views and navigation

| View | Behaviour |
| --- | --- |
| Overview | Title, readiness badge, count line (`Checked X of Y items, Z not checked`), research loop picture, who/what/when/where/why/how strip, as-of block, relationship map. |
| Navigator | Filter box. Sections: For you (unresolved comments that mention me), Workspaces, Pages (indented tree), Publishable pages, Containers, Elements, and, when filtering, Other workspaces (matches in every other workspace; clicking switches workspace and opens it). |
| Board | Interactive canvas (section 6). |
| Pages | Page tree, page form, each page's containers with a per-page "Show as" view choice. |
| Containers | Every container, its kind, what it holds, the pages that show it, and its visibility. |
| Master data | One table per item kind; edit, verify, confirm. Each row shows the definition and other names. The Data model panel lists kinds, verbs and match strengths; a workspace adds its own kinds (plural name, unique reference letter, meaning) and verbs (reverse, meaning, same-kind rule; order words refused), and removes its own when nothing uses them. A custom verb's reverse is listed too, marked as its reverse. Defaults cannot be removed. Singular and plural names of a kind count as the same kind. |
| Research | Question queue (orange, cap 12), run one or all (4 at a time), sources, linked artifacts. |
| Ask Claude | Chat with tools (section 10), plus autopilot. |
| Review | Gate checks, adversarial review with tests. |
| Outputs | Audiences for this workspace (add your own or from executive, practitioner and auditor presets) and the writing made for each. Writing uses only Master data in the audience's scope and keeps trust labels. An output is out of date when an item or link in its scope changed, was added or removed since it was written, or its audience changed (name, detail, tone, scope or publishable); it shows why. Publishable is a label on the audience and its outputs; Copy works for every output. Rebuild rewrites only out-of-date outputs. |
| .Plan | The work queue; table and Kanban. |
| Inbox | Captured thoughts for this workspace, newest first, with state (waiting, breaking down, broken down, failed, undone, reviewed), what each breakdown made and skipped, the original words, and actions: Mark reviewed, Undo breakdown, Break down again, Delete. A switch turns background breakdown on or off (a user setting). The tab badge counts thoughts waiting. **+ Thought** in the header and Alt+N open the capture dialog from any view. |
| .Rules | Standard rules plus workspace rules, reading order, contradiction check, one-click fix. |
| How it works | The full standard, searchable. |

A side bar (Navigator) shows on wide screens and as a drawer on narrow ones: filter, Focus (dims non-matching boxes on the board), workspaces, a board minimap (click to jump), page tree, containers. **Planned (stream B):** always-on tree, auto-minimise, orientation-aware placement. Browser Back and Forward move through views, workspaces, pages and the selected element: the address fragment records them as `view-t<topic>-p<page>-s<selected>` (letters, digits and hyphens only, the form Claude artifacts pass on). A move you make adds a history entry; a default the app fills in (the workspace or page picked when none was named) replaces the current entry. Back closes an open dialog. Old links such as `#map` still work.

**Pinning.** The navigator can be pinned open with the Pin button in its header (Unpin to release). Pinned, it stays docked and open in every screen mode: on wide screens beside the page as before; in narrow landscape as a docked panel that pushes the page instead of a drawer; in portrait as a bottom panel up to 40% of the screen height, with the page padded so nothing hides behind it. A pinned navigator ignores click-away and Escape; Minimise unpins it first. Pinning is a user setting (it follows the person to every device). A new person starts pinned unless the app owner turned that off (see [Settings](10-settings.md)). Unpinning leaves it open until the next click away.

The layout is responsive with no horizontal page scroll at phone (390 px), tablet and desktop widths.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Navigation tree: WAI-ARIA Authoring Practices, Tree View pattern. Exceptions (gaps): the side bar is a nested list of links today, without `role="tree"`, arrow-key movement or type-ahead. Stream B owns closing this gap.
- View tabs: links with `aria-current="page"`, not the ARIA Tabs pattern, because each view has its own URL.
- Back and forward: HTML Living Standard session history (URL fragment navigation, `hashchange`, `history.replaceState`). Exceptions: containers are reached through their page, so they have no entry of their own; selecting a link between boxes is not recorded; inside Claude the artifact frame's history is joined with the host page's, so Back may also leave the app at the first entry.
- Responsive layout: CSS media queries at 700 px and 1100 px. Exceptions: none.
