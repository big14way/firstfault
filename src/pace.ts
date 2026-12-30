import { createProviderFromModel, type ModelProvider, type ModelRequest, type ModelResponse } from "@future-agi/omega-core";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Space a provider's calls so a model's requests-per-minute limit is not hit, and wait the limit
 * out when it is hit anyway. A requests-per-day limit is passed on at once: waiting does not help.
 */
export const paced = (provider: ModelProvider, perMinute: number, pause: (ms: number) => Promise<void> = sleep): ModelProvider => {
  const gap = 60_000 / Math.max(1, perMinute);
  let next = 0;
  const turn = async (): Promise<void> => {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + gap;
    if (at > now) await pause(at - now);
  };
  const generate = async (request: ModelRequest): Promise<ModelResponse> => {
    for (let attempt = 0; ; attempt++) {
      await turn();
      try {
        return await provider.generate(request);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const limited = /\b429\b|rate.?limit|RESOURCE_EXHAUSTED|quota/i.test(message) && !/PerDay/i.test(message);
        if (attempt >= 5 || !limited) throw error;
        await pause(Math.min(60_000, 15_000 * (attempt + 1)));
      }
    }
  };
  return new Proxy(provider, {
    get: (target, prop) => {
      if (prop === "generate") return generate;
      // Without stream() the runtime calls generate(), which is the one that is paced.
      if (prop === "stream") return undefined;
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
    has: (target, prop) => (prop === "stream" ? false : Reflect.has(target, prop))
  });
};

const made = new Map<string, ModelProvider>();

/**
 * When FIRSTFAULT_RPM is set, every model Firstfault calls goes through one paced provider per
 * model, shared by the whole process. Unset, Omega builds the provider itself and nothing is paced.
 */
export const pacedFromEnv = (): ((model: string) => ModelProvider) | undefined => {
  const perMinute = Number(process.env["FIRSTFAULT_RPM"] ?? "");
  if (!Number.isFinite(perMinute) || perMinute <= 0) return undefined;
  return (model: string): ModelProvider => {
    let provider = made.get(model);
    if (!provider) {
      provider = paced(createProviderFromModel(model), perMinute);
      made.set(model, provider);
    }
    return provider;
  };
};
