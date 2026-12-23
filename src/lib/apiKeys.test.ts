import { test } from "node:test";
import assert from "node:assert/strict";
import { keysToText, textToKeys } from "./apiKeys.ts";
import { MEMBER_ENV_KEYS } from "./envFile.ts";

test("메모장 저장 → 불러오기: 모든 키가 그대로 돌아온다", () => {
  const keys = Object.fromEntries([...MEMBER_ENV_KEYS].map((k, i) => [k, `$2a$10$x/${i}+a=b==`]));
  assert.deepEqual(textToKeys(`\uFEFF${keysToText(keys)}`, MEMBER_ENV_KEYS), keys);
});

test("메모장 불러오기: 설명·빈 값·모르는 이름·서버 전용 키는 건너뛴다", () => {
  const text = '# OPENAI_API_KEY=no\n메모\n OPENAI_API_KEY = "sk-1" \nGEMINI_API_KEY=\nAPP_SECRET=x\nSUPABASE_URL=y\nPEXELS_API_KEY=p';
  assert.deepEqual(textToKeys(text, MEMBER_ENV_KEYS), { OPENAI_API_KEY: "sk-1", PEXELS_API_KEY: "p" });
});
