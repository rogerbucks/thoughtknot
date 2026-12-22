---
covers: "One idea can be used in several places. A linked copy says when its original changed, and it's compared word by word."
---

# 49. Linked copies

One idea is often needed in two places. Pick a note, item, picture or group, then **Use it somewhere else**. A press on
a page adds it there, with one Undo.

## Standards that apply

- WCAG 2.2, 1.4.1 Use of Color. Added words are bold and underlined, and removed words are struck through. A screen
  reader hears "Added" and "Removed".
- WCAG 2.2, 2.5.8 Target Size. The tag under a copy is 24 high and works from the keyboard.

## Three ways to use it

| Way           | What a change does                                                     | Where                          |
| ------------- | ---------------------------------------------------------------------- | ------------------------------ |
| The same one  | Shows in both places, as it is one record ([41](41-finding-things.md)) | Pages of this workspace        |
| Linked copy   | Each side can differ, and the copy says when its original changed      | Any page the content may go to |
| Separate copy | Nothing. There is no link back                                         | Any page the content may go to |

- **The same one** is chosen to begin with. In another workspace it becomes a linked copy, because an element lives in
  one workspace. The list says so.
- A picture or a group lives on one canvas, so it is copied.
- The copy lands below everything on that page, so nothing there moves. A page without a canvas gets one.
- Links between the picked elements are copied with them.

## What the tag says

| Tag                               | What happened                          |
| --------------------------------- | -------------------------------------- |
| Linked copy                       | Both say the same                      |
| Copy, edited here                 | Only the copy was changed              |
| Original changed                  | Only the original was changed          |
| Original changed, and so did this | Both were changed                      |
| Original deleted                  | The original is gone. The copy is safe |

- The tag sits under the copy on the canvas. A press opens the comparison, word by word.
- **Take the change** brings over only the fields the original changed. It never happens by itself.
- **Keep mine** leaves the copy alone and waits for the next change.
- **Make it separate** ends the link and keeps the copy.
- The original lists its copies. **Linked copies** in the command list shows every one for this workspace, changed ones
  first. One press updates all those nobody edited.
- Size, place, colour, tags and trust belong to each side, so they are never compared.

## What is kept

A copy is an ordinary element. A separate record in `copies` names the copy and its original, and holds what both said
when they last agreed. Without that, a change to the original could not be told from a change to the copy.

## What stays safe

- A copied item starts not checked. It is not checked again after a change is taken. Only a person confirms it.
- Private content stays out of a workspace others can see. A client's work stays with that client. The list names each
  workspace that is not offered, and why. The same rule is asked again before a change is taken.
- The record that joins a copy to its original is never shared, so a shared copy does not say where it came from.
- Content held back from sharing stays held in its copy, and a clearance does not travel ([19](19-obsidian-sync.md)).
- A copy in another workspace does not name items of the first one. Such a mention is left out, or becomes plain words.
