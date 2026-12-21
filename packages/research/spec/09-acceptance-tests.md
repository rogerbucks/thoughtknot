---
covers: "Automated and manual tests a rebuild must pass."
---

# Acceptance tests

Automated. Each test drives the built app in a real browser over a stand-in for the runtime. It compares what it prints with the output it is known to give. Current build: one browser scenario per test. Each test's proof is its own file in the 09-tests folder, named after the test, so adding a test never touches this file. The app's docs view shows them all as one table here.

<!-- acceptance-tests -->

Static. The app's script is checked as one piece, because all its parts share one scope. No name may be declared twice, since the second silently replaces the first everywhere. No undeclared name may be used.

Manual, in the real runtime (at each release): AI calls (search, verify, review, rule check, @Claude), live embeds, presence with a second person, private storage and the shared copy (checked once on 20 December 2026 with test pages: private write and read work, listing other people's storage is refused, an embedded copy saves what it is sent and acknowledges it), Back and Forward inside the Claude frame.

## Standards that apply

Where a published standard covers a behaviour, it is cited here and only the exceptions are spelled out.

- Planned: an automated accessibility check (axe-core rules for WCAG 2.2 AA) in the browser tests.
