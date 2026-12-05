# GraphSpec for Swift

The graph spec's process core in Swift. It has no outside dependencies and builds for macOS 13 and iOS 16.
Licence: MPL-2.0, as the JavaScript and Python libraries.

## What is here

- **The plain graph:** `Graph`, `Node`, `Edge` and `Value`.
- **Refusals:** `Refusal` carries the same stable code as the JavaScript library, from `refusal-codes.json`.
- **The process core:** `coreOfEight`, `transitionsOf`, `promoteTransition`, `processPath`, `guardOf`, `guardAllows`,
  `runningRuleOf` and `overrideRunningRule`.
- **Runs:** `runLog`, `currentOf`, `holdersOf`, `enterState`, `leaveState`, `moveRun`, `withEntries` and `refreshCurrent`.

## What is not here yet

- **Guard expressions:** `guardAllows` runs a named function. An expression is refused with the code `GS01`, never guessed.
- **The reachability query** and **a pinnable release.**

## Testing

Run `npm run test:swift` from the repository root, or `swift test` in this folder. The tests read
`packages/graph-spec/test/process-core-cases.json` directly. A case that names a function not ported yet fails the run.
