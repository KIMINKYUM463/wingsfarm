import assert from "node:assert/strict";
import { test } from "node:test";
import { pickTags, tagUserText } from "./tagAi.ts";

const ai = (tags: string[], checks: string[] = [], synonyms: string[] = []) => ({ item: "석류", synonyms, tags, checks, tips: [] });

test("pickTags: 상품과 동떨어진 태그는 쿠팡 2개·스마트스토어 1개까지만", () => {
  const list = ["요거트 토핑", "홈카페 재료", "디저트 장식", "생석류", "석류 과일"];
  assert.deepEqual(pickTags(ai(list), "석류", "coupang").tags, ["생석류", "석류과일", "요거트토핑", "홈카페재료"]);
  assert.deepEqual(pickTags(ai(list), "석류", "smartstore").tags, ["생석류", "석류과일", "요거트토핑"]);
});

test("pickTags: 띄어쓰기만 다른 중복·상품명에 있는 말·효능 표현을 빼고 개수를 지킨다", () => {
  assert.deepEqual(pickTags(ai(["#석류 선물", "석류선물", "석류", "갱년기석류", "생석류"], ["이란산 석류", "석류선물", "5kg"]), "석류", "coupang"), {
    tags: ["석류선물", "생석류"],
    checks: ["이란산석류"],
  });
  assert.equal(pickTags(ai(Array.from({ length: 30 }, (_, i) => `석류${i}번`)), "석류", "coupang").tags.length, 20);
});

test("pickTags: 다른 이름도 상품 이름으로 본다", () => {
  assert.deepEqual(pickTags({ ...ai(["귤한박스", "햇밀감"], [], ["귤", "밀감"]), item: "감귤" }, "제주 감귤", "smartstore").tags, ["귤한박스", "햇밀감"]);
});

test("tagUserText: 네이버 검색어가 없으면 그 줄을 뺀다", () => {
  const input = { product: "석류", note: "", channel: "coupang" as const };
  assert.ok(!tagUserText(input, []).includes("네이버"));
  assert.ok(tagUserText(input, ["석류 1000"]).endsWith("석류 1000"));
});
