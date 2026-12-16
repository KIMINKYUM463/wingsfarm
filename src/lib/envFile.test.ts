import { test } from "node:test";
import assert from "node:assert/strict";
import { upsertEnv } from "./envFile.ts";

test("upsertEnv replaces existing, appends missing, keeps comments", () => {
  const before = "# 주석\nOPENAI_API_KEY=\nOPENAI_MODEL=x";
  const after = upsertEnv(before, { OPENAI_API_KEY: "sk-a$b", PEXELS_API_KEY: "p1" });
  assert.equal(after, "# 주석\nOPENAI_API_KEY=sk-a\\$b\nOPENAI_MODEL=x\nPEXELS_API_KEY=p1\n");
  assert.equal(upsertEnv("", { A: "1" }), "A=1\n");
});
