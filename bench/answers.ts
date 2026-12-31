// Score a check against an answer key, whatever shape the key comes in.
//
//   node src/cli.ts check <runs> --json findings.json     first, without the key anywhere near it
//   node bench/answers.ts findings.json <answer key>      then count
//
// The key can be JSON (a list, or an object keyed by run id), one JSON object per line, or a
// table with a header row. See src/answers.ts for the field names it understands.
import { readFile } from "node:fs/promises";
import { parseAnswers, scoreAgainst, scoreLines, type Scored } from "../src/answers.ts";

const [findingsPath, answersPath] = process.argv.slice(2);
if (findingsPath === undefined || answersPath === undefined) {
  console.error("Usage: node bench/answers.ts <findings.json> <answer key>");
  process.exit(2);
}

const findings = (JSON.parse(await readFile(findingsPath, "utf8")) as { runs?: Scored[] }).runs;
if (!Array.isArray(findings)) {
  console.error(`${findingsPath} is not a findings file. Write one with: node src/cli.ts check <runs> --json findings.json`);
  process.exit(2);
}
let answers;
try {
  answers = parseAnswers(await readFile(answersPath, "utf8"));
} catch (error) {
  console.error(`${answersPath}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
const undecided = answers.filter((answer) => answer.failed === null).length;
if (undecided > 0) console.log(`${undecided} of ${answers.length} answers do not say pass or fail in a way this reads; they are left out.`);
console.log(scoreLines(scoreAgainst(findings, answers)).join("\n"));
