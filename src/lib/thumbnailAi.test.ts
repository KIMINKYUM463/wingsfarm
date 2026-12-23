import assert from "node:assert/strict";
import { test } from "node:test";
import { addSubShot, editShot, type ThumbnailPlan } from "./thumbnailAi.ts";

const shot = (id: string) => ({ id, role: "sub" as const, title: "단면", scene: "반으로 자른 사과", prompt: "OLD english prompt" });

test("editShot: 고친 설명이 이미지 지시문에 들어가고 옛 지시문은 빠진다", () => {
  const s = editShot(shot("sub1"), { scene: "바구니에 담긴 사과" });
  assert.ok(s.prompt.includes("바구니에 담긴 사과") && !s.prompt.includes("OLD"));
  assert.equal(s.title, "단면");
});

test("addSubShot: 빼고 더해도 번호가 겹치지 않고 9장을 넘지 않는다", () => {
  const plan: ThumbnailPlan = { productSummary: "", main: null, subs: [shot("sub1"), shot("sub3")] };
  assert.equal(addSubShot(plan).subs.at(-1)?.id, "sub4");
  let p = plan;
  for (let i = 0; i < 12; i++) p = addSubShot(p);
  assert.equal(p.subs.length, 9);
  assert.equal(new Set(p.subs.map((s) => s.id)).size, 9);
});
