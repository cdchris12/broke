// Run: node src/lib/llm/config.test.ts
import assert from "node:assert/strict";
import { configured, localApiKey, localBase, localModel, probeLocal, type CliState } from "./config.ts";

const base: CliState = {
  claude: { installed: false, loggedIn: false },
  codex: { installed: false, loggedIn: false },
  gemini: { installed: false },
  opencode: { installed: false, models: [] },
  local: { reachable: false, models: [] },
};
const get = (s: Partial<CliState> = {}, env: Record<string, string> = {}) =>
  Object.fromEntries(configured(env, { ...base, ...s }).map((p) => [p.id, p]));

let p = get();
assert.deepEqual(Object.values(p).map((x) => x.ready), [false, false, false, false, false]);
assert.ok(p.claude.howTo?.some((h) => h.command === "claude"), "install steps include signing in");

p = get({ claude: { installed: true, loggedIn: false } });
assert.equal(p.claude.ready, false);
assert.match(p.claude.reason!, /run `claude` once/);

p = get({ claude: { installed: true, loggedIn: true, plan: "Max" }, codex: { installed: true, loggedIn: true }, gemini: { installed: true } });
assert.equal(p.claude.ready, true);
assert.equal(p.claude.model, "Claude Code · Max plan");
assert.equal(p.claude.howTo, undefined);
assert.equal(p.codex.ready, true);
assert.equal(p.gemini.ready, true);

p = get({ local: { reachable: true, models: ["llama3.1", "qwen2.5"] } });
assert.equal(p.local.ready, true);
assert.equal(p.local.model, "llama3.1", "first installed model when LOCAL_LLM_MODEL is unset");
assert.equal(get({ local: { reachable: true, models: ["llama3.1"] } }, { LOCAL_LLM_MODEL: "qwen2.5" }).local.model, "qwen2.5");
assert.equal(get({ local: { reachable: true, models: [] } }).local.ready, false);
p = get({ opencode: { installed: true, models: [] } });
assert.equal(p.opencode.ready, false, "installed with no models is not ready");
p = get({ opencode: { installed: true, models: ["opencode/glm-5.3-flash-free", "openrouter/qwen/qwen3-coder"] } });
assert.equal(p.opencode.ready, true);
assert.equal(p.opencode.model, "opencode/glm-5.3-flash-free", "first listed model is the default");
assert.deepEqual(p.opencode.models.map((m) => m.id), ["opencode/glm-5.3-flash-free", "openrouter/qwen/qwen3-coder"]);

// Generic OpenAI-compatible providers: canonical settings, standard aliases, labels and bearer keys.
assert.equal(localBase({ OPENAI_COMPATIBLE_BASE_URL: "http://llmman:8080/v1/" }), "http://llmman:8080/v1");
assert.equal(localBase({ OPENAI_BASE_URL: "https://provider.example/v1" }), "https://provider.example/v1");
assert.equal(localModel({ OPENAI_COMPATIBLE_MODEL: "trusted/model" }), "trusted/model");
assert.equal(localModel({ OPENAI_MODEL: "gpt-compatible" }), "gpt-compatible");
assert.equal(localApiKey({ OPENAI_COMPATIBLE_API_KEY: "secret" }), "secret");
assert.equal(localApiKey({ OPENAI_API_KEY: "standard-secret" }), "standard-secret");
assert.equal(localApiKey({}), "local");
p = get({ local: { reachable: true, models: ["discovered"] } }, { OPENAI_COMPATIBLE_BASE_URL: "http://llmman:8080/v1", OPENAI_COMPATIBLE_MODEL: "trusted/model", OPENAI_COMPATIBLE_NAME: "llmman" });
assert.equal(p.openai.label, "llmman");
assert.equal(p.openai.model, "trusted/model");
assert.equal(p.openai.ready, true);
assert.deepEqual(p.openai.models.map((m: { id: string }) => m.id), ["trusted/model", "discovered"], "the configured model stays selectable");
p = get({ local: { reachable: true, models: [] } }, { OPENAI_COMPATIBLE_BASE_URL: "http://llmman:8080/v1", OPENAI_COMPATIBLE_MODEL: "trusted/model" });
assert.deepEqual(p.openai.models.map((m: { id: string }) => m.id), ["trusted/model"], "no /models endpoint is needed with an explicit model");

const realFetch = globalThis.fetch;
try {
  globalThis.fetch = async (_input, init) => {
    assert.equal(init?.headers && new Headers(init.headers).get("authorization"), "Bearer secret");
    return new Response("not implemented", { status: 404 });
  };
  const probe = await probeLocal({ OPENAI_COMPATIBLE_BASE_URL: "http://llmman:8080/v1", OPENAI_COMPATIBLE_API_KEY: "secret", OPENAI_COMPATIBLE_MODEL: "trusted/model" });
  assert.equal(probe.reachable, true, "an explicit model works without a /models implementation");
  assert.deepEqual(probe.models, []);
  globalThis.fetch = async () => new Response("unauthorized", { status: 401 });
  assert.equal((await probeLocal({ OPENAI_COMPATIBLE_BASE_URL: "http://llmman:8080/v1", OPENAI_COMPATIBLE_MODEL: "trusted/model" })).reachable, false, "bad credentials are not readiness");
  globalThis.fetch = async () => Response.json({ data: [{ id: "one" }, { id: 42 }, { id: "two" }] });
  assert.deepEqual((await probeLocal({ OPENAI_COMPATIBLE_BASE_URL: "http://llmman:8080/v1" })).models, ["one", "two"]);
} finally {
  globalThis.fetch = realFetch;
}
console.log("config: ok");
