# Logic models: statements that facts are checked against

This note sets out section 78 of [the editor requirements](../../requirements/editor-requirements.md), held as wave 17a
(workstream LM1). It started as a Checks section and became logic models after the owner's answers of 5 Dec 2026.

## What a logic model is

- **A set of statements** that stand for a logical position or a relationship. Complex implications can be written.
- **Not a fact.** Facts pass through a model to be verified. The model never adds a fact to the graph.
- **It may cover anything:** any number of things, kinds, data sets or the results of other models.
- **Each case gets one of three results:** passing, failing or unknown. Unknown names the missing fact.
- **The user sets what a failure does,** for each model: only report it, or also block an export or release.

## The five readings of `a > b > c`

The guard grammar allows a chain. There are five ways to read it.

- **Fold from the left:** `(a > b) > c`. This compares true or false with a number. It was the old behaviour, silently.
- **Fold from the right:** `a > (b > c)`. It has the same fault.
- **Each link on its own:** `a > b and b > c`. Python reads it this way. **This is the one chosen.**
- **Every pair:** `a > b`, `b > c` and `a > c`. It is the same for `>`, but not for `!=`, where `a != b != c` would then mean all three differ.
- **Refuse the chain** and make the person write `and`. It is safe but breaks a form people already know.

Both engines now read the third way, with each middle value read once. See requirements/guard-language.md.

## The options weighed

- **Extend the guard language** with more words. Cheap, but a guard says when a step may happen. It has no cases, results or reasons.
- **A Check feature** that tests each thing of a kind. It fits one kind at a time, not a position across many things and data sets.
- **A rule language of its own.** It is the most powerful and the most to build, read twice and teach.

## The choice

- **A logic model feature built on what exists.** Guards give each test and lenses show the failures.
  Calculated values give the inputs and the section 25 completeness report gives the counts.
- **Statements are written in plain words, in shorthand with logic symbols, or both.** Both read the same.
- **The result is a verdict for each case,** shown as a badge, a table-view column, a lens and a problems list.

## The worked example

Roger's example: "Bob only wants to marry Ann or Sarah. Sarah will only marry Bob if he wants kids. Sarah will only
marry Bob while he is 18–35 years old. Bob will only marry Sarah if her hair is red. Ann will not marry Bob until he is
36+, and only when she already has two kids of her own."

A case is one proposed marriage. The facts are what the graph holds about the people.

### In plain words

1. Bob will marry only Ann or Sarah.
2. Sarah will marry Bob only if Bob wants kids.
3. Sarah will marry Bob only while Bob is 18 to 35.
4. Bob will marry Sarah only if Sarah's hair is red.
5. Ann will marry Bob only when Bob is 36 or over, and only when Ann already has two kids of her own.

### In symbols

1. `marries(Bob, x) → x = Ann ∨ x = Sarah`
2. `marries(Sarah, Bob) → Bob.wants_kids`
3. `marries(Sarah, Bob) → 18 ≤ Bob.age ≤ 35`
4. `marries(Bob, Sarah) → Sarah.hair = 'red'`
5. `marries(Ann, Bob) → Bob.age ≥ 36 ∧ Ann.kids ≥ 2`

Statement 3 uses a chain, so it needs the Part 1 fix: `18 ≤ Bob.age ≤ 35` means `18 ≤ Bob.age ∧ Bob.age ≤ 35`.

### Facts that pass

Case: Bob marries Sarah. Bob is 30 and wants kids. Sarah's hair is red.

- Statement 1 passes: Sarah is allowed. Statement 2 passes: he wants kids. Statement 3 passes: 30 is in 18 to 35.
- Statement 4 passes: red hair. Statement 5 does not apply to this case.
- **Result: passing.**

### Facts that fail, with the explanation

Case: Bob marries Sarah. Bob is 30 and wants kids. Sarah's hair is brown.

- Statements 1, 2 and 3 pass. Statement 4 fails.
- **Result: failing.** The explanation it would give:
  - **Case:** Bob marries Sarah.
  - **Statement broken:** "Bob will marry Sarah only if Sarah's hair is red."
  - **Facts:** Sarah's hair is brown, and the statement needs red.
- What happens next depends on the model's setting: the failure is only reported, or it also blocks an export or release.

### Facts that come out unknown

Case: Bob marries Sarah. Bob wants kids. Sarah's hair is red. Bob's age is not recorded.

- Statements 1, 2 and 4 pass. Statement 3 cannot be read.
- **Result: unknown.** The explanation names the missing fact: Bob's age, needed by statement 3.
- Unknown is never counted as a pass or as a fail. If another statement had failed, the result would be failing.

## Decided

- **Unknown stands apart** from passing and failing (Roger, 5 Dec 2026). It names the missing fact and is never counted
  as either.
- **A model covers anything.** It is a set of statements and not a fact. Its failure setting is chosen for each model
  (Roger, 5 Dec 2026).
- **Statements may be written in plain words, in symbols, or both,** and both read the same (Roger, 5 Dec 2026).
- **It sits in the plan as held wave 17a,** after calculated values and before intents (Roger, 5 Dec 2026).

## Open questions for Roger

1. **Where does a model sit in the notation?** Which block holds a model's statements: a new block, or a line in a
   block that already exists?
