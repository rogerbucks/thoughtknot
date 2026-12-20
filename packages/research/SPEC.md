# ThoughtKnot (research board app): product specification

This spec describes the app well enough that a person or an AI could rebuild it on any platform. It is vendor-neutral: where the current build uses a particular runtime, the requirement comes first and the current binding second ("Current build: ...").

The spec stands alone. It names no source files, modules or work streams, so it can be copied elsewhere as it is. Lines that start "Current build:" describe how this build meets a rule, and a rebuild may meet it another way. Planned work is marked **Planned** and says what it will do; everything else describes the app as built.

## Standards first

Where a published standard already covers a behaviour (WCAG, WAI-ARIA, SKOS, W3C PROV, Pointer Events, platform conventions, file formats), each area file cites it under "Standards that apply" and lists only the exceptions. A rebuild follows the cited standard except where an exception says otherwise. New behaviour does the same: cite the standard if one applies, and spell out only what differs.

## Read in this order

Load only what the task needs. Files 01, 02 and 12 are needed for any rebuild; the rest are one area each. File 12 is a critical requirement: every PR is checked against it.

Each area file is named by its number and starts with a `covers` line saying what it holds. The app's docs view lists them all here as one table, so adding an area never touches this file.

<!-- spec-index -->

## Keeping this spec current

- A change to the app's behaviour changes this spec in the same change. How the repository enforces that is in its developer notes.
- New behaviour goes in the section it belongs to, with its rules stated so they can be tested.
- A new area file starts with its own `covers` line. A new automated test gets its own file in the 09-tests folder.
- When a planned item is built, replace **Planned** with the behaviour as built.
- Name behaviour, never code: no file names, module numbers, work-stream letters or pull request numbers.
- Keep each area file under about 300 lines. Split an area into two files rather than let one grow.
