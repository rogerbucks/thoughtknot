# Look and feel

The exact values are in [tokens.json](tokens.json) and [icons.json](icons.json). This page says how to use them.

## The feel in six rules

1. **Content first.** The canvas or page fills the screen. Tools sit at the edges.
2. **Calm.** Two greys and one accent. Colour is kept for meaning and for telling tools apart.
3. **Icons over words.** One switch shows the words beside every icon.
4. **Do it now, undo after.** No "are you sure", and no question after an action.
5. **Keep the place.** Opening, saving and coming back never move what the person was looking at.
6. **Never trap.** Escape or a press outside puts away one thing at a time, and no words are lost.

## Screens

### Canvas, dark

![The same canvas in the dark theme.](pictures/canvas-dark.jpg)

### Document

![A page read from top to bottom, with its contents beside it.](pictures/document.jpg)

### Home

![Home with workspaces, what needs attention and first steps.](pictures/home.jpg)

### Search and commands

![The search box over the canvas, listing pages and commands.](pictures/search.jpg)

### Ready to share?

![The list of what is still open before sharing, with a link to each fix.](pictures/ready-to-share.jpg)

### Timeline and table

![Dated to-dos as bars, with the same rows in a table below.](pictures/timeline.jpg)

![The records of a workspace in a table, with their trust labels.](pictures/table.jpg)

### View gallery

![The gallery of views beside a canvas. Each card is a small picture of this page in that view.](pictures/views.jpg)

### Phone

![Three phone screens: the canvas, the menu and the tools.](pictures/phone.jpg)

Two faults show in these pictures. Do not copy them:

- At 1,280 px wide, the page name and the "Not ready to share" pill wrap onto two lines. Shorten them instead.
- Timeline headings and buttons use an older navy. New work uses the accent colour.

## Colour

Light and dark are both designed. Neither is an inversion of the other.

| Use | Light | Dark |
| --- | --- | --- |
| Ground, with a dot every 20 px | `#F7F7F5`, dot `#D9D9D5` | `#121214`, dot `#2A2A2E` |
| Surface: bars, notes, sheets | `#FFFFFF` | `#1C1C1F` |
| Border | `#E2E2DF` | `#2E2E33` |
| Text, and quiet text | `#1C1C1E`, `#6B6B70` | `#F2F2F4`, `#A1A1A8` |
| Accent: main button, selection | `#4338CA` | `#4F46E5` |
| Selected, and its text | `#EAE9FB`, `#312E81` | `#2B2A4A`, `#C7D2FE` |
| **Official** | `#15803D` | `#4ADE80` |
| **My link** | `#2563EB` | `#60A5FA` |
| **Not checked** | `#B45309` | `#FBBF24` |
| Danger | `#B91C1C` | `#F87171` |
| Floating dark menu | `#1C1C1E` | `#2C2C30` |

Green, blue and amber are for trust only, and each has its word beside it. A person's own note colours may not look like a trust label.

### Tool colours

Each tool keeps its own colour everywhere, so it is found by eye.

| Colour | Tools |
| --- | --- |
| Slate | Pointer, search, settings, help, fit, details, copy |
| Amber | Note, capture, highlighter, tidy up |
| Indigo | Draw, pen, edit, pages |
| Green | Image, check, export, done |
| Sky | Connect, link, home, group, share, new page, document, pages and elements panel |
| Purple | Ask Claude, summarise, colour palette |
| Pink | Comment, eraser, graph |
| Teal | Table, status, outline, shapes, filter |
| Orange | Pan, voice, tags, text colour, slides |
| Red | Delete, lasso |

Tools, More and Close stay grey. A drawing tool also shows a bar under its icon in the colour it will use.

## Type

| Use | Font | Size and weight |
| --- | --- | --- |
| Body text | Noto Sans | 15 px, line height 1.5 |
| Controls | Noto Sans | 14 px, 500 |
| Menus and sheets | Noto Sans | 16 px on a phone, 14 px on a computer |
| Small labels | Noto Sans | 12 px. Section heads are upper case, 600, spacing 0.04 em |
| Card heading | Bricolage Grotesque | 18 px, 700 |
| Page title | Noto Sans | 28 px, 700 |
| References and codes | The system's monospace | 12 px |

Both fonts are free under the SIL Open Font License 1.1. Keep the licence text with them.

## Space and shape

- Space comes in steps of 4, 8, 12, 16, 24 and 32 px.
- Corners are 8 px on controls, 10 on notes, 12 on bars and 18 on sheets.
- Targets are 36 px for a mouse and 44 px for touch.
- Icons sit on a 24 px grid, drawn at 18 to 22 px. They have a 1.8 px line, round ends and no fill.
- Only floating bars have a shadow. Notes have a border and no shadow.

## Layout on a computer

| Part | Place and size | What it holds, in order |
| --- | --- | --- |
| Rail | Left, 68 px, or 232 with words | Search, Pages and elements, Home, Capture, Pages, Check, Ask Claude. Discussions and Settings at the foot |
| Top bar | 56 px high | Workspace and page name, the four views used last, All views, Filter, share status, Share |
| Dock | Bottom middle, floating | Pointer, Note, Shapes, Draw, Image, Connect, "Ask or do...", Tools |
| Zoom | Bottom right, floating | Undo, Redo, minus, percent, plus |
| Minimap | Above Zoom | Every box, and a frame for the view |
| Side panel | Beside the content | Pages and elements on the left, details on the right |

- View names show beside their icons from 1,100 px wide.
- Home is at most 640 px wide. Tables and plans are at most 1,080.
- A dialog is 560 px or 94% of the screen, whichever is less. A wide one is 1,000.
- A message shows at the top middle for 5 seconds, or 9 when it has Undo.
- Nothing floating may cover another floating part. The minimap goes first when there is no room.

## Layout on a phone

Below 768 px the phone layout is used.

- **Top bar**, 52 px: the page name with its workspace under it, help, and Share with a badge for what is open.
- **Bottom bar**: Menu, "Ask or do..." and Tools.
- **Panels** are sheets from the bottom, up to 85% of the height, with 18 px top corners. Search opens at the top, clear of the keyboard.
- **Tools** opens a strip that scrolls sideways. It holds Undo, Redo, Add existing, Note, Shapes, Image, Table, Draw, Pan and Lasso. Then come Group, Tidy up, Fit, Export, Voice, Connect, Comment, Ask Claude, Filter, Templates and Reorder.
- **Drawing** swaps the bottom bar for the pens and Done.

## Parts of the canvas

| Part | How it looks |
| --- | --- |
| Note | 190 px wide and as tall as its words. Surface colour, 1 px border, 10 px corners. A small quiet line says who wrote it |
| Item | 190 by 56 px. Name in bold, code or kind in monospace. Its border and tint show its trust colour |
| Group | A dashed frame with a pale tint and a bold name at the top left |
| Selected | A 2.5 px accent outline. A round link dot on the right, a square resize handle at the bottom right |
| Canvas link | A dotted grey curve, with its words in a small box in the middle |
| My link | A dashed blue line |
| Official link | A solid green line |
| How sure | A small pill on the lower edge of a thesis, such as "Sure: medium" |
| Shape | A note with an outline: rectangle, rounded, ellipse, diamond, triangle, hexagon, slanted or drum. Words sit in the middle |
| Near | With a mouse, a faint accent outline shows what a click would pick |
| Page card | 520 by 360 px, a live and smaller view of the page. A sub-page is 260 by 150 |

### Menus

- **Element menu:** a dark bar above the box, or below it near the top of the screen. A computer shows Edit, Note colour, Text colour, Link, Comment, Tags, Ask Claude, Details, Remove from this page and More. A phone shows Edit, Note colour, Text colour, Link, Remove from this page and More.
- **Link bar:** the same dark bar beside a picked link, with its words, its arrow and Delete.
- **Bar for several:** New page with these, Copy, Summarise, Group, Colour, Tags, Delete and More, with the number picked.
- **Tool ring:** eight round slices about the finger, on a long press on empty canvas. They are Note, Draw, Highlighter, Image, Link, Lasso, Ask Claude and All tools.
- **Colour selector:** quick colours first, then the ones used most, then the full range. It warns when words would be hard to read.

## Mouse and trackpad

| Do this | It does this |
| --- | --- |
| Click on or near something | Selects the closest box, link or ink and shows its menu. Click again for what lies beneath |
| Click empty canvas | Clears the selection, and adds nothing |
| Double-click a box | Edits its words in place |
| Drag a box | Moves it, and everything else that is picked |
| Drag an edge or corner | Resizes. Double-click it to fit the words |
| Drag the link dot | Makes a link, or a linked new note on empty space |
| Drag with Ctrl or Cmd | Places it exactly, with no snapping |
| Drag with Alt and Shift | Makes a copy that says what it was copied from |
| Wheel or two fingers | Moves the canvas |
| Pinch, or Ctrl or Cmd and the wheel | Zooms around the pointer |
| Space and a drag | Moves the canvas, also from on top of a note |
| Hold a button still for half a second | Opens the menu for what is under the pointer |
| Drag with the right button | Moves the canvas. With Pan on, it selects instead |
| Quick right click on a canvas | Nothing |

## Touch

| Do this | It does this |
| --- | --- |
| Tap a box | Selects it and shows its menu |
| Tap empty canvas | Puts away the menu or the selection |
| Drag one finger | Moves the canvas |
| Two fingers | Moves and zooms. It never counts as a tap |
| Hold a box | A ring of actions for that box |
| Hold empty canvas | The tool ring |
| Swipe down from the top | Search |
| Lasso, then drag | Picks what is inside, then turns itself off |

## Keys

Single letters do nothing while a person types.

| Key | It does this |
| --- | --- |
| V, N, S, P, I, L, T | Pointer, Note, Shapes, Draw, Image, Connect, Tools |
| B, F | Pages and elements panel, Filter |
| Ctrl or Cmd+K | Search and commands |
| Ctrl or Cmd+Z, and with Shift, or Y | Undo, Redo |
| Ctrl or Cmd+A, D | Pick all, Duplicate |
| Enter or F2 | Edit the selected box |
| Delete or Backspace | Take off the page, with Undo. Pictures, links and frames are deleted |
| Arrows, with Shift | Move by 8 px, by 1 px |
| 0, plus, minus | 100%, one step in, one step out |
| Shift+1, Shift+2 | Fit everything, fit what is picked |
| Escape | Put away one thing, the nearest first |
| Menu key or Shift+F10 | The menu of what is selected |
| Alt+N | Capture a thought |
| Alt+Shift+N | Capture from any program (desktop app) |
| Alt+Shift+A | Pause or restore the display choices |
| Arrows, Page, Space, Home, End | Move through Slides |
| Ctrl or Cmd+Enter | Finish a note |
| 1 to 4, and G | Quick views, and the view gallery |

## Motion

| What moves | How |
| --- | --- |
| Menus and rings | Grow in for 0.12 s, easing out |
| A card that changes stage | Glides for 0.42 s, with a note in words for 4 s. At most 40 cards at once |
| Tooltip | After 0.25 s, then at once when moving along a bar |
| Long press | 0.5 s, and a slip of 10 px is allowed |
| Comment preview | In after 0.2 s, out after 0.3 s |

Nothing bounces, loops or moves by itself. With reduced motion on, every change is instant.

## Words

Short, plain and in sentence case. Say what happened, then what the person can do.

| Where | Words to use |
| --- | --- |
| Trust labels | "Not checked", "My link", "Official" |
| Share status | "Not ready to share · 2 to fix" |
| After an action | "Taken off this page · Undo" |
| The request box | "Ask or do..." |
| A plan from Claude | "Claude will", then the list, then a button to apply it |
| On a suggestion | "Accept", "Discuss", "Turn down" |
| The welcome | "Welcome to ThoughtKnot". "A place to research a subject and see how it fits together." |
| Its two buttons | "Explore a sample", "Start a workspace" |
| A failure | What failed, that the words are safe, and "Try again" |

- Never blame the person, and never use a code name or an error number alone.
- Never say Claude confirmed something. Claude suggests, and a person confirms.
- An empty screen says what goes there and gives one button to start.

## The app's own mark

Two interlocked rings on a navy disc. The disc is `#1D3557` and the rings are `#F1FAEE`. On a 256 px square, the rings have a radius of 52 and a 22 px line. Their centres are at 98 and 158 across.
