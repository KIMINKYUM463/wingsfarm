import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAgriProduct } from "./agri.ts";

describe("농수산물 상품명 판별", () => {
  it("농수산물은 통과", () => {
    for (const n of ["파프리카", "무우", "제주 노지 감귤 5kg 로얄과", "[한정특가] 여수 당일조업 자연산 조개 순살", "완도 활전복 1kg", "국산 참기름 300ml", "생물 고등어 2손"]) {
      assert.equal(isAgriProduct(n), true, n);
    }
  });
  it("화장품·공산품은 걸러냄", () => {
    for (const n of ["닥터벨머 아미노클리어 아크네 버블 폼 클렌저 150ml", "[고속수분/쿨링진정] 비욘드 엔젤 아쿠아 이온 히알루론10% 수분 진정 크림 100ml", "헤이미쉬 올클린밤 120ml", "나이키 에어 포스 1 07 CW2288-111"]) {
      assert.equal(isAgriProduct(n), false, n);
    }
  });
});
