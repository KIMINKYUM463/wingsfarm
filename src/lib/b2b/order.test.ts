import { test } from "node:test";
import assert from "node:assert/strict";
import { B2B_OPTIONS, findOption, shippingFee, suggestOption } from "./order.ts";

test("쿠팡 상품명으로 턴업 옵션을 추천하고, 겹치는 게 없으면 비운다", () => {
  const key = suggestOption("국내산 골드키위 특대과 2kg 18과 내외");
  assert.match(findOption(key)!.name, /골드키위.*2kg/);
  assert.equal(suggestOption("블루투스 이어폰"), "");
  assert.ok(B2B_OPTIONS.every((o) => o.price > 0));
});

test("배송비: 모두 무료면 0, 하나라도 유료면 4,000, 제주·도서산간은 더", () => {
  assert.equal(shippingFee([{ free: true }], false), 0);
  assert.equal(shippingFee([{ free: true }, { free: false }], false), 4000);
  assert.equal(shippingFee([{ free: true }], true), 5000);
  assert.equal(shippingFee([], true), 0);
});
