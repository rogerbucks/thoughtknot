# Settings

Settings is a view of its own (tab "Settings"). Three levels, each saved where it belongs:

| Level | Stored in | Who can change it | Travels with |
| --- | --- | --- | --- |
| User | The person's private document `data/users/<id>/settings` (last copy also kept on the device, used until the store answers) | The person only; nobody else can read it, the app owner included | The person, on every device |
| Workspace | `topic.settings` on the workspace record | Anyone who can edit the workspace | The workspace, when shared, split or merged |
| App | One shared document, `app/settings` | The app owner only (others see the values, read-only) | This copy of the app |

Precedence where two levels set the same thing: workspace, then user, then app, then the built-in default.

## User settings

- **Pin the navigator open** (default: the app setting for new people, which defaults to on). See [Views and navigation](07-views-and-navigation.md).
- **Claude follows the board** (default on): the default for workspaces that do not set their own. The Board's own checkbox is a per-device override; changing this setting clears it.
- **Open the app on**: where I left off (default), Overview, Navigator, Board or Pages. Used only when the app opens with no address. A new person gets the app setting instead.
- **Break down captured thoughts in the background** (default on): set from the switch in the Inbox. See [Capture](11-capture.md).
- **Export format**: Markdown (default), web page or CSV; shown first in the Export dialog.
- **Display and accessibility**, with presets named by need, never by diagnosis: Standard (every choice back on the device), Easier to read (large text, more contrast, wider spacing, underlined links, strong focus), Fewer distractions (less motion, no board minimap). A preset shows as selected only while every choice matches it; otherwise the screen says Custom. Each choice also saves on its own. Where the device or browser has a matching setting, the choice starts on **Follow my device** and the option says what the device asks for now; the person can instead set it on or off for this app only, so a device-wide setting need not apply here all the time:

  | Choice | Follow my device reads | Own options |
  | --- | --- | --- |
  | Text size (default: follow) | The browser's default text size, as a scale of 16 px | Standard, Large 112%, Larger 125% |
  | Motion (default: follow) | `prefers-reduced-motion` | Less motion, Full motion |
  | Contrast (default: follow) | `prefers-contrast` | More contrast, Standard contrast |
  | Light or dark (default: follow) | `prefers-color-scheme` | Light, Dark |
  | Click and tap targets (default: standard) | `pointer: coarse` (bigger on touch screens) | Standard, Bigger (44 px) |
  | Text spacing (default: standard) | None | Standard, Wider |
  | Links (default: only where they stand out) | None | Always underline |
  | Keyboard focus (default: standard) | None | Thick and easy to spot |
  | Board minimap (default: on) | None | On, Off |

  A change in the device's settings applies at once to every choice that follows it.
- **Pause my display choices on this device**: the switch "Use my display choices on this device", Alt+Shift+A anywhere, or the header's Display button (shown only once the person has a choice of their own) sets every choice back to the device on this device only, until turned back on. The choices stay saved. The pause is kept on the device (`localStorage` `rb.dispPause`), never in the settings document, so other devices are not changed.

## Workspace settings

- **Open questions at most**: 1 to 12 (default 12). It can only lower the standard's cap of 12.
- **As-of date goes stale after**: 1 to 365 days (default 30). Used by the sharing gate.
- **Claude follows this board**: use my setting (default), on, or off.
- **Show comments as**: Icon (default), Title link or Card. A page or a single comment can choose its own (see 13).
- Name and scope: opens Edit topic.

## App settings

- **New people start with the navigator pinned** (default on).
- **New people open the app on** (default Overview).

## Rules

- Every control saves on change and confirms with a short toast. There is no Save button.
- Changing a setting never moves the person's place: no navigation, no scroll jump, the open view stays.
- Not settings, on purpose: nothing becomes official without the person's Confirm; Claude's additions always start as not checked; private records never leave by export; the question cap cannot go above 12.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Accessibility: WCAG 2.2 level AA is the floor for every display choice. The device's preferences (CSS Media Queries Level 5 `prefers-reduced-motion`, `prefers-contrast`, `prefers-color-scheme`; Level 4 `pointer`) are the default; the person's own choice for this app wins over them, and Pause returns to them. Text spacing uses the SC 1.4.12 values (line height 1.5, paragraph spacing 2 em, letter spacing 0.12 em, word spacing 0.16 em). Bigger targets use SC 2.5.5's 44 by 44 CSS px. Exception: text size uses CSS `zoom` on the page regions rather than the root font size, because the current styles are in pixels, so Follow my device reads the browser's default size and zooms by it.
- Nothing here guesses a condition: only the device's own media queries are read, and presets are named by need (`no_condition_guess`).
- Settings storage follows data minimisation (GDPR Article 5(1)(c)) and data protection by default (GDPR Article 25): user settings are private to the person.
