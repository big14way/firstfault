// Write a set of recorded runs several times over, each copy under new ids.
// Used to measure what a check finds when the same fault is in a batch more than once.
//
//   node bench/repeat.ts samples/trip-rich.json 2 > /tmp/trip-twice.jsonl
//   node src/cli.ts check /tmp/trip-twice.jsonl
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const [file, times] = process.argv.slice(2);
if (file === undefined || !(Number(times) >= 1)) {
  console.error("Usage: node bench/repeat.ts <runs.json with {\"spans\": [...]}> <times>");
  process.exit(2);
}

const spans = (JSON.parse(await readFile(file, "utf8")) as { spans: Record<string, unknown>[] }).spans;
const ID_FIELDS = ["trace_id", "span_id", "parent_span_id", "session_id"];
const renamed = (id: string, copy: number): string => createHash("sha256").update(`${copy}:${id}`).digest("hex").slice(0, id.length);

for (let copy = 0; copy < Number(times); copy++) {
  for (const span of spans) {
    const out = { ...span };
    // The first copy keeps its ids, so an answer key for the original runs still fits it.
    if (copy > 0) for (const field of ID_FIELDS) if (typeof out[field] === "string" && out[field] !== "") out[field] = renamed(out[field] as string, copy);
    console.log(JSON.stringify(out));
  }
}
