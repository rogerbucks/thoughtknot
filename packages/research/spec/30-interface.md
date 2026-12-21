---
covers: "The redesigned interface: design tokens, one icon set with a labels setting, five jobs in the navigation, board gestures, the Ask-or-do bar and Draw."
---

# 30. Interface

The board fills the screen. Actions appear where the finger or cursor already is. This area sets the look, the
navigation and the board's controls for phone, tablet and desktop. It builds on Content first (spec 28), which hides
chrome, and replaces that chrome with a designed set of controls.

Until the work is complete, "Use the new interface" in Settings turns it on for one device. When it is complete, it
becomes the default.

## Standards that apply

- WCAG 2.2, 1.4.3 Contrast (Minimum): text contrast of at least 4.5 to 1.
- WCAG 2.2, 1.4.1 Use of Color: status always has a word as well as a colour.
- WCAG 2.2, 2.5.8 Target Size (Minimum): touch targets of at least 44 by 44 pixels here, above the 24 pixel minimum.
- WCAG 2.2, 2.5.1 Pointer Gestures: every gesture has a single-pointer, visible equivalent.
- WCAG 2.2, 4.1.2 Name, Role, Value: every icon button has a name and shows pressed and expanded states.
- WAI-ARIA Authoring Practices 1.2: menu button, dialog and toolbar patterns.
- Apple Human Interface Guidelines and Material Design 3: controls at the bottom of a phone, within thumb reach.

## Principles

1. **Content first.** Chrome takes at most 15% of the first screen on a phone and 10% on a desktop.
2. **No tool modes for everyday work.** Gestures place, link and select. Draw is the only real mode.
3. **Actions go where attention already is:** on the element, under the thumb, or in one bar at the bottom.
4. **Claude does the clerical work.** It shows a plan, waits for Confirm, and every change can be undone.
5. **Icons first.** One labels setting puts text on every button on the device.
6. **The same features everywhere.** Desktop, tablet and phone differ only in layout.
7. **Plain words.** The interface never says container, element or .Plan.

## Visual system

One small set of tokens replaces ad hoc styles. New controls use these tokens and never fixed values.

| Token | Value |
| --- | --- |
| Font | Inter, falling back to the system font. Interface sizes 12, 14 and 16 px; titles 28 px |
| Spacing | 4, 8, 12, 16, 24 and 32 px |
| Radius | 8 px controls, 10 px notes, 12 px bars and panels, 18 px sheet tops |
| Ground | #F7F7F5 with a 20 px dot grid in #D9D9D5 |
| Surface | #FFFFFF with a #E2E2DF border |
| Ink | #1C1C1E; muted text #6B6B70 |
| Accent | #4338CA, for the primary button only; selected tint #EAE9FB with #312E81 text |
| Status | Official #15803D, My link #2563EB, Not checked #B45309 |
| Danger | #B91C1C; on a dark menu #FCA5A5 |
| Highlight | #FEF08A note fill, #EAB308 pen |
| Icons | Line icons with a 1.8 px stroke at 18 to 22 px, one set across the app |

**Light and dark.** Every token has a dark value. The interface follows the device's light or dark setting. The Theme
choice in Settings (Follow my device, Light or Dark) overrides it. Dark values keep text contrast at 4.5 to 1 or more.

| Dark token | Value |
| --- | --- |
| Ground and surface | #121214 and #1C1C1F |
| Ink and muted text | #F2F2F4 and #A1A1A8 |
| Accent | #4F46E5 |
| Status | Official #4ADE80, My link #60A5FA, Not checked #FBBF24 |
| Danger | #F87171 |

The font is not fetched from outside: the app uses Inter where the device has it and the system font otherwise.

**Button styles.** There are three. Primary is filled with the accent, at most one per screen. Secondary is white with
a border. Quiet is an icon or text with no border. Dropdowns are never used as action buttons; actions go in menus.

## Navigation

The app has five jobs. Every other view is reached through search, the command palette or the menu.

| Job | Holds | Badge |
| --- | --- | --- |
| Home | Recent topics and what changed | None |
| Capture | Inbox, scratch notes and voice capture | Count of unfiled items |
| Boards | The pages and boards of the current workspace | None |
| Check | The sharing gate: fixes first, passes collapsed | Count of fixes |
| Ask Claude | A conversation about the workspace | None |

**Moved to search and the palette.**

- Views: Overview, Navigator, Master data, Data sources, Research, Review, Outputs, Decisions, the plan and the rules.
- More views: Orphans, Methods, Evidence, Theses, Blind spots and App docs.
- Actions: New topic, Private, Backup, Split or merge and Export.

**Desktop and tablet** (768 px wide and up). A 68 px icon rail holds search (Ctrl+K or ⌘K), the five jobs and Settings.
With labels on, it widens to 232 px and lists the workspace's boards. The top bar holds the breadcrumb, which also
switches boards and workspaces, the view switch (Board, Outline, Slides), the share pill and Share.

**Phone.** The top bar holds only the title, the current view, help and Share with its fix-count badge. The bottom bar
holds Menu, the Ask-or-do field and Tools. Menu opens a bottom sheet. Search comes first, then "View this page as"
(Board, Outline, Slides, Graph). The five jobs, the workspace's boards, Settings and the labels setting follow.

**Share pill.** It reads "Not ready to share · N to fix" and opens Check. Share is the only primary button on the
screen.

**Command palette.** Ctrl+K or ⌘K opens it on a desktop, and the search in the rail or the menu opens it anywhere. It
finds the five jobs, every view, the workspace's boards, other workspaces, items by name and the workspace actions.
Arrow keys move and Enter runs. Text that is not a command is offered as "Ask Claude: <text>", which goes to Claude's
plan.

## Labels and icon buttons

- **Show labels on all buttons** sits in Settings, under "Interface on this device", and at the foot of the phone menu.
  It is off by default and kept per device. When on, every icon button shows its text: bars, the rail, strips, rings,
  the element menu and Share. Menu lists always show text.
- Every icon button is a real button, reachable by Tab, with an accessible name. On a desktop its tooltip names its
  shortcut.
- Every icon button is at least 44 by 44 px on a touch screen and 36 by 36 px with a mouse.
- A button that turns something on shows it as pressed. A button that opens a menu or strip shows it as expanded.

## Messages

Messages appear at the top, just under the title bar. They never cover the bottom bar, the context strip or the element
menu. They carry Undo where it applies.

## Reduced motion

Ring and sheet animations are off when the device asks for reduced motion.
