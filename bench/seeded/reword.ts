// A harmless rewording of an agent's instructions: a few words swapped for others that mean
// the same, with every tool name, number and condition left as it was. Used to make control
// runs (bench/seeded/controls.ts): good runs whose instructions merely read differently.

const SWAPS: [RegExp, string][] = [
  [/You are the/g, "You work as the"],
  [/\bcustomer\b/g, "client"],
  [/steps in order, using the tools/g, "steps in this order, with the tools"],
  [/If a tool fails, try it again, at most twice more\./g, "When a tool fails, retry it up to two more times."],
  [/, then stop\./g, ", and then stop."],
  [/Answer in one sentence at the end\./g, "Finish with a one-sentence answer."]
];

/** The same instructions in other words. Returns the text unchanged if none of the swaps applies. */
export const reword = (instructions: string): string => SWAPS.reduce((text, [from, to]) => text.replace(from, to), instructions);
