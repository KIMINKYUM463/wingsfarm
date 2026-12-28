import test, { describe, it } from "node:test";
import assert from "node:assert/strict";
import { marketQuery, relevant, similarWeight, weightKg } from "./market.ts";

describe("쿠팡 시장가 계산", () => {
  it("중량 읽기", () => {
    assert.equal(weightKg("완도 활전복 1kg"), 1);
    assert.equal(weightKg("대게딱지장 400g"), 0.4);
    assert.equal(weightKg("감귤 2.5kg x 2"), 5);
    assert.equal(weightKg("S급 러시아 박달대게"), null);
  });
  it("검색어 정리", () => {
    assert.equal(marketQuery("[⭐제주도 산지 배송⭐] 제주 노지 감귤"), "제주 노지 감귤");
    assert.equal(marketQuery("★초특가 루비에스 미니사과"), "루비에스 미니사과");
    assert.equal(marketQuery("S급 러시아 박달대게  (자숙)"), "S급 러시아 박달대게");
  });
  it("비슷한 규격", () => {
    assert.equal(similarWeight(2, 2.5), true);
    assert.equal(similarWeight(1, 3), false);
    assert.equal(similarWeight(null, 1), false);
  });
  it("엉뚱한 상품 거르기", () => {
    assert.equal(relevant("스너글 초고농축 섬유유연제 오리지널 허거블 코튼 본품", "A급 러시아 대게"), false);
    assert.equal(relevant("키친아트 뉴 티타늄 코팅 프라이팬", "A급 러시아 대게"), false);
    assert.equal(relevant("[산지직송]영덕박달대게(대) 3마리", "A급 러시아 대게"), true);
    assert.equal(relevant("러시아 활 킹크랩 2kg", "A급 러시아 대게"), false);
  });
});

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
