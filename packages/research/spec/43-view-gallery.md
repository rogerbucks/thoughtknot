---
covers: "Other: the view gallery, the four views used last, and the keys that switch views."
---

# The view gallery

A page can be shown in many ways, and the list keeps growing. The views used last stay one press away. A gallery of small pictures shows all of them.

## The quick views

- **Four at most.** The top bar shows the page's four quick views and marks the current one. They are kept for each page, in this browser.
- **Places hold still.** Using a quick view moves nothing. A view from the gallery takes the place of the one used longest ago.
- **A new page** starts with Canvas, Document and the planning views it already has data for.
- **Keys.** 1 to 4 press the quick views, from left to right. G opens the gallery. Tooltips name the keys. They do nothing while a person types.

## The gallery

- **All views** opens it. Each card is a small picture of this page in that view. It is drawn from the page's own content, and a line says what the view is for.
- **Groups.** Good for this page comes first, worked out from what the page holds. Then come Read and write, See connections, Plan, and Compare and decide.
- **The box** finds a view from a question or a name, such as "when is it due". Enter picks the first match. It finds the looks inside Graph too (spec/60).
- **Peek.** Resting the pointer on a card, or moving to it with the arrow keys, shows the page in that view. Leaving it, or Escape, puts the page back. A peek is saved nowhere.
- **Every view opens.** One the page has no data for yet says how to start it, such as "Drag notes onto dates" (spec/38).

## The view a page opens in

- **Make this the default** sits at the foot of the gallery, for the view in use. It sets the page's default view, with Undo. The gallery marks that view "Default".
- The page's record keeps the default in `view`, so it is the same on every device and for everyone the page is shared with.
- **A person's own choice wins** on the device they made it on. Without one, the page opens in its default. With no default, it opens as a Canvas.

## On a phone

The menu shows the four quick views as pictures. All views under them opens the gallery as a sheet, with the box at the top. There is no peek, because a finger has nothing to rest.

## Adding a view

A view registers its group, its line, its words for the box, how to start it and its picture with `regView`. It then shows in the gallery, and nothing else needs to change.
