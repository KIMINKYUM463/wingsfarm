import test from "node:test";
import assert from "node:assert/strict";
import type { RegisterInput } from "../../lib/market.ts";
import { noticesFor } from "./coupang.ts";

test("noticesFor: 값이 없어도 빈칸으로 보내지 않는다 (쿠팡이 등록을 거절함)", () => {
  const names = ["품목 또는 명칭", "세부 품목군별 표시사항", "원산지", "소비자상담관련 전화번호"];
  const meta = { noticeCategories: [{ noticeCategoryName: "농수축산물", noticeCategoryDetailNames: names.map((n) => ({ noticeCategoryDetailName: n, required: "MANDATORY" })) }] };
  const input = { name: "활 꽃게", weight: "5kg", count: 1, origin: "국산", phone: "" } as RegisterInput;
  assert.deepEqual(noticesFor(meta, input).map((n) => n.content), ["활 꽃게", "상세페이지 참조", "국산", "상세페이지 참조"]);
  assert.equal(noticesFor(meta, { ...input, phone: "02-000-0000" })[3].content, "02-000-0000");
});
