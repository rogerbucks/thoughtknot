// Counts the steps that a program took. V8 counts how often each block of code runs, which is the same on a slow and on
// a fast machine.

/** How many blocks ran, in the files whose address starts with `from`. */
export function stepsIn(scripts, from) {
  let steps = 0;
  for (const { url, functions } of scripts) {
    if (!url.startsWith(from) || url.includes('/node_modules/')) continue;
    for (const { ranges } of functions) for (const { count } of ranges) steps += count;
  }
  return steps;
}
