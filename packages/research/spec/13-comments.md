---
covers: "Comments on the board, pages and elements; icon, title link or card; hover and long-press preview."
---

# Comments anywhere

People can comment on the board itself, on a page, and on any element (item, note, group or container). Each comment thread shows as an icon, a title link or a card, and a short preview pops up on hover or long-press.

## Threads

- **Element thread.** Comments whose `target` is an item, note, group or container id. One thread per element; its first comment is the root. Opened from the element's dialog, or by tapping its title link or card on the board.
- **Pinned comment.** A root comment with `pin: true` that stands on its own. On a board it carries `x`, `y` and `target` = the container id (`main` for the Board tab); on a page it carries `target` = the page id and no position. Replies carry `parent` = the root id and the same `target`. A board or page can hold any number of pinned comments.
- Because every comment keeps a real `target`, comments follow their page, container or element when it is shared, split or merged (see 08).
- Each comment may have a `title` (up to 80 characters). Without one, the first six words of the text stand in.
- Comment text and titles are always shown as plain text, never as HTML, and the app makes no links from them (see 12).
- Mentions, @Claude replies, resolve and reopen work as in 04. A thread can also close as a decision or a to-do (see 45). Resolving a pinned comment resolves its whole thread; deleting its root deletes the replies. A change to more than one comment runs as one journaled change (see 12). That covers resolve, reopen and delete of a thread. All of it happens or none of it, and a deleted thread offers Undo.

## Display: icon, title link or card

- **Icon**: a speech-bubble badge with the count of open comments (elements: top right of the box; board pins: a round icon; pages: a round button).
- **Title link**: the title as an underlined link (elements: just above the box's top right corner).
- **Card**: a small card with the title, the first lines of the text and the count (elements: to the right of the box; pages: a card in the page's comment strip).
- Which one applies, first match wins: the thread root's `display`, then the page's `cmDisplay` (when the board or element is shown on that page), then the workspace setting `topic.settings.cmDisplay` (see 10), then Icon. The comment dialog has a "Show as" choice for the thread; the page strip has a "Comments:" choice for the page.
- Tapping a title link or card opens the thread; it never picks up or opens the box it sits beside. Tapping an element's icon opens the element's dialog, which holds its thread, as before.

## Adding comments

- **Board**: the speech-bubble+ button (labelled "Add comment") in the Board toolbar and in every board container's toolbar asks for a title, the comment and how to show it. The pin lands to the right of the selected box, or at the top left of what is in view.
- **Page**: "Comment on this page" in the strip under the page title. Resolved page comments are listed under "Resolved (n)" there and can be reopened.
- **Element**: the comment box in the element's dialog, with an optional title.
- Board pins can be dragged to a new place; a drag never opens the thread. Resolved board pins stay faded in place so they can be reopened.

## Preview popup

- With a mouse, resting on a comment for about 0.2 s shows a popup: title, where it is, every comment of the thread (author and text), Open thread and Resolve. A long thread scrolls, starting at the newest, and a resolved comment says so. It closes about 0.3 s after the pointer leaves both the comment and the popup, on Escape, or on a press elsewhere.
- With touch or a pen, pressing and holding for 0.5 s without moving more than 10 px shows the same popup. The release that ends a long-press opens nothing else. The browser's own long-press menu is suppressed on comments.
- With a keyboard, focusing a comment shows the popup; Enter or Space opens the thread; Escape closes the popup.
- The popup stays inside the window: below the comment, or above it when there is no room.

## Standards that apply

- Popup behaviour follows WCAG 2.2 1.4.13 (Content on Hover or Focus): it can be dismissed with Escape, the pointer can move onto it without it closing, and it stays until the pointer leaves or the person dismisses it. Exception: it also closes on a press elsewhere, so it never covers the board while the person works.
- Pointer input: W3C Pointer Events. Long-press has no published standard; 500 ms with a 10 px move tolerance follows common mobile platform practice.
- Keyboard: WCAG 2.2 2.1.1. Board comments are focusable (`tabindex="0"`, `role="button"`) with an accessible name that includes the title.
