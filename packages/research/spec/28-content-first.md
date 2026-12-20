---
covers: "The content leads on every screen; tools, admin and help wait behind Tools and the More menu until asked for."
---

# 28. Content first

A document, whiteboard or table is the reason a page exists. It takes the screen. Controls, admin and help stay out
of the way until the person asks for them, through a toolbar, a menu or the navigator.

## Standards that apply

- WCAG 2.2, 1.4.10 Reflow: content reads at 320 CSS pixels wide without sideways scrolling.
- WCAG 2.2, 2.4.11 Focus Not Obscured: a fixed bar or menu never covers the focused control.
- WCAG 2.2, 4.1.2 Name, Role, Value: the More button has a name, and Tools says whether it is on.
- HTML Living Standard, the `popover` attribute: the More menu closes on Escape or a click away.
- Material Design 3 and Apple Human Interface Guidelines: a top app bar of one row, with overflow actions in a menu.

## Rules

1. **Lean is the default.** Every screen starts lean. Show all tools brings back every control where it was before.
2. **The choice is kept per device.** A phone can stay lean while a desktop shows every tool. Where the browser
   blocks storage, the choice holds for the visit.
3. **Three quarters for content.** On a page, the content gets at least 75% of the first screen, on a phone held
   upright and on a desktop.
4. **One-row header.** The header holds the navigator button, the workspace, quick capture and More. On a phone held
   upright the app name hides. Workspace actions such as New topic, sharing, Backup and Split or merge live in More.
5. **A page shows its name, its modes and its content.** The list of pages, page admin, page comments and each
   container's tool row hide. The Tools button beside the page name shows them, and pressing it again hides them.
6. **Editing tools on small screens.** On a phone or a narrow screen, a board's add row and the page's add row hide too.
   The board's own bar of select, pan and zoom stays on one scrolling row.
7. **A board fills the screen.** A page's whiteboard grows to the height of the screen, less the header and its bar.
8. **Help waits.** The short explanations under view titles hide when lean. They show with all tools.
9. **The navigator gives way on small screens.** On a phone or a narrow screen, a lean app does not pin the navigator
   open. It opens as a sheet or drawer and minimises when the person clicks away. Pinning applies on wide screens.
10. **Nothing is lost.** Lean only hides. Every action is still reachable through More, Tools, the context menu or the
    navigator.
