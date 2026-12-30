import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const RUNS_FILE = /\.(json|jsonl|ndjson)(\.gz)?$/i;

/** The runs files behind a path: the file itself, or every runs file in the folder and the folders under it. */
export const runFiles = async (path: string): Promise<string[]> => {
  if (!(await stat(path)).isDirectory()) return [path];
  const entries = await readdir(path, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile() && RUNS_FILE.test(entry.name)).map((entry) => join(entry.parentPath, entry.name)).sort();
};

/** A runs file's text. A gzip file is unpacked first, whatever its name. */
export const readRuns = async (path: string): Promise<string> => {
  const bytes = await readFile(path);
  return (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes).toString("utf8");
};
