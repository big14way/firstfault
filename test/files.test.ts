import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { readRuns, runFiles } from "../src/files.ts";

test("a folder gives every runs file in it and under it, in a fixed order, and nothing else", async () => {
  const dir = await mkdtemp(join(tmpdir(), "firstfault-"));
  try {
    await mkdir(join(dir, "later"));
    await writeFile(join(dir, "b.jsonl"), "{}");
    await writeFile(join(dir, "a.json"), "{}");
    await writeFile(join(dir, "notes.txt"), "not runs");
    await writeFile(join(dir, "later", "c.ndjson.gz"), gzipSync("{}"));
    assert.deepEqual(await runFiles(dir), [join(dir, "a.json"), join(dir, "b.jsonl"), join(dir, "later", "c.ndjson.gz")]);
    assert.deepEqual(await runFiles(join(dir, "a.json")), [join(dir, "a.json")]);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("a gzip file is unpacked, whatever it is called", async () => {
  const dir = await mkdtemp(join(tmpdir(), "firstfault-"));
  try {
    await writeFile(join(dir, "runs.json.gz"), gzipSync('{"spans":[]}'));
    await writeFile(join(dir, "packed.json"), gzipSync('{"spans":[1]}'));
    await writeFile(join(dir, "plain.json"), '{"spans":[2]}');
    assert.equal(await readRuns(join(dir, "runs.json.gz")), '{"spans":[]}');
    assert.equal(await readRuns(join(dir, "packed.json")), '{"spans":[1]}');
    assert.equal(await readRuns(join(dir, "plain.json")), '{"spans":[2]}');
  } finally {
    await rm(dir, { recursive: true });
  }
});

test("an option the command does not know stops it, instead of being dropped", () => {
  const cli = new URL("../src/cli.ts", import.meta.url).pathname;
  const typo = spawnSync(process.execPath, [cli, "check", "runs.json", "--no-store"], { encoding: "utf8" });
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /Unknown option --no-store\./);
  // Nor is a second file: half the runs checked would look like all of them.
  const two = spawnSync(process.execPath, [cli, "check", "a.json", "b.json"], { encoding: "utf8" });
  assert.equal(two.status, 2);
  assert.match(two.stderr, /check takes one file or one folder, and 2 were given: a\.json, b\.json\./);
  const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /check <folder>/);
});
