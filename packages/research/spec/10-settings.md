---
covers: "User, workspace and app settings, display presets, precedence and what is deliberately not a setting."
---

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
- **Open the app on**: Home (default), my last board, Overview, Navigator, Board or Pages. The classic layout has where I left off in place of the first two. Used only when the app opens with no address. A new person gets the app setting instead.
- **Break down captured thoughts in the background** (default on): set from the switch in the Inbox. See [Capture](11-capture.md).
- **Export format**: Markdown (default), web page or CSV; shown first in the Export dialog.
- **Show notes in**: as written (default) or a language. The board shows a current translation where one exists. See [Note languages and translation](21-translation.md).
- **Display and accessibility** has three presets, named by need, never by diagnosis:
  - Standard puts every choice back on the device.
  - Easier to read sets large text, more contrast, wider spacing, underlined links and strong focus.
  - Fewer distractions sets less motion and hides the board minimap.
- A preset shows as selected only while every choice matches it. Otherwise the screen says Custom.
- Each choice also saves on its own. Some choices start on **Follow my device**: the device or browser has a matching setting. The option says what the device asks for now.
- The person can set any choice on or off for this app only. So a device-wide setting need not apply here all the time.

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
- **Pause my display choices on this device** sets every choice back to the device, on this device only.
  - Three ways: the switch "Use my display choices on this device", Alt+Shift+A anywhere, or the header's Display button.
  - The button shows only once the person has a choice of their own.
  - The choices stay saved. The pause is kept on the device (`localStorage` `rb.dispPause`), never in the settings document. Other devices do not change.

## Workspace settings

- **Open questions at most**: 1 to 12 (default 12). It can only lower the standard's cap of 12.
- **As-of date goes stale after**: 1 to 365 days (default 30). Used by "Ready to share?".
- **Claude follows this board**: use my setting (default), on, or off.
- **Show comments as**: Icon (default), Title link or Card. A page or a single comment can choose its own (see 13).
- **Translate this workspace's notes into**: language codes, empty by default (off). Claude translates new and changed notes by itself, as auto, not checked (see 21).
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

- Accessibility: WCAG 2.2 level AA is the floor for every display choice.
- The device's preferences are the default: CSS Media Queries Level 5 `prefers-reduced-motion`, `prefers-contrast` and `prefers-color-scheme`, and Level 4 `pointer`. The person's own choice for this app wins over them. Pause returns to them.
- Text spacing uses the SC 1.4.12 values. Lines: 1.5. Paragraphs: 2 em. Letters: 0.12 em. Words: 0.16 em.
- Bigger targets use SC 2.5.5's 44 by 44 CSS px.
- Exception: text size uses CSS `zoom` on the page regions, not the root font size. The current styles are in pixels. So Follow my device reads the browser's default size and zooms by it.
- Nothing here guesses a condition: only the device's own media queries are read, and presets are named by need (`no_condition_guess`).
- Settings storage follows data minimisation (GDPR Article 5(1)(c)): user settings are private to the person and hold only what the app needs.
