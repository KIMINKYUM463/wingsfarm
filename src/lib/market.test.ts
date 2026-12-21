import test from "node:test";
import assert from "node:assert/strict";
import { cleanTags, listPriceFor, priceFor } from "./market.ts";

test("priceFor: 수수료·마진 뺀 뒤에도 원가가 남는 판매가 (100원 올림)", () => {
  const p = priceFor(10000, 15, 10.8);
  assert.equal(p % 100, 0);
  assert.ok(p * (1 - 0.258) >= 10000);
  assert.equal(priceFor(10000, 60, 40), 0);
});

test("listPriceFor·cleanTags", () => {
  assert.equal(listPriceFor(14000, 30), 20000);
  assert.deepEqual(cleanTags("사과, 사과,#청송사과\n" + "가".repeat(30)), ["사과", "청송사과", "가".repeat(20)]);
});
