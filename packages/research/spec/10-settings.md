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
- **Show notes in**: as written (default) or a language. The board shows a current translation where one exists. See [Note languages and translation](21-translation.md).
- **Display**, with presets named by need, never by diagnosis: Standard, Easier to read (large text, more contrast), Fewer distractions (less motion, no board minimap). Each choice also saves on its own: text size (standard, large 112%, larger 125%), motion (follow my device, less), contrast (follow my device, more), board minimap (on, off). A preset shows as selected only while every choice matches it; otherwise the screen says Custom.

## Workspace settings

- **Open questions at most**: 1 to 12 (default 12). It can only lower the standard's cap of 12.
- **As-of date goes stale after**: 1 to 365 days (default 30). Used by the sharing gate.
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

- Accessibility: WCAG 2.2 level AA is the floor for every display choice. Device preferences win: CSS Media Queries Level 5 `prefers-reduced-motion` and `prefers-contrast` apply even when the app setting says otherwise. Exception: text size uses CSS `zoom` on the page regions rather than the root font size, because the current styles are in pixels. CSS `zoom` is not supported in Firefox before version 126, so there text size has no effect.
- Settings storage follows data minimisation (GDPR Article 5(1)(c)): user settings are private to the person and hold only what the app needs.
