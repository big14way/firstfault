import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModelProvider, ModelRequest, ModelResponse } from "@future-agi/omega-core";
import { paced } from "../src/pace.ts";

const provider = (answers: (string | Error)[]): { provider: ModelProvider; calls: () => number } => {
  let calls = 0;
  const fake = {
    id: "test:model",
    supports: ["text"],
    generate: async (_request: ModelRequest): Promise<ModelResponse> => {
      const answer = answers[calls++];
      if (answer instanceof Error) throw answer;
      return { content: answer } as unknown as ModelResponse;
    },
    stream: () => { throw new Error("stream must not be used"); }
  };
  return { provider: fake as unknown as ModelProvider, calls: () => calls };
};

test("calls are spaced to the per-minute rate", async () => {
  const waits: number[] = [];
  const { provider: inner } = provider(["a", "b", "c"]);
  const model = paced(inner, 12, async (ms) => { waits.push(ms); });
  for (let i = 0; i < 3; i++) await model.generate({} as ModelRequest);
  assert.equal(waits.length, 2);
  assert.ok(waits.every((ms) => ms > 4000 && ms <= 10_000), `waits were ${waits.join(", ")}`);
  assert.equal(model.stream, undefined);
  assert.equal(model.id, "test:model");
});

test("a per-minute limit is waited out, a per-day limit is passed on at once", async () => {
  const minute = provider([new Error("429 quota exceeded: GenerateRequestsPerMinutePerProjectPerModel-FreeTier"), "ok"]);
  const first = paced(minute.provider, 600, async () => {});
  assert.equal(((await first.generate({} as ModelRequest)) as unknown as { content: string }).content, "ok");
  assert.equal(minute.calls(), 2);

  const day = provider([new Error("429 quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier"), "never"]);
  const second = paced(day.provider, 600, async () => {});
  await assert.rejects(() => second.generate({} as ModelRequest), /PerDay/);
  assert.equal(day.calls(), 1);
});
