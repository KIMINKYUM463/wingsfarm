import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanReply, csAutoPrompt, DEFAULT_CS_SETTINGS, fromCenter, fromProduct } from "./coupangCs.ts";

test("fromProduct: 답이 없는 상품 문의만", () => {
  const r = fromProduct([
    { inquiryId: 1, sellerProductId: 9, content: " 언제 와요? ", inquiryAt: "t", commentDtoList: [] },
    { inquiryId: 2, content: "답 있음", commentDtoList: [{}] },
  ]);
  assert.deepEqual(r, [{ key: "product:1", kind: "product", id: "1", sellerProductId: "9", product: "", question: "언제 와요?", at: "t" }]);
});

test("fromCenter: 진행 중이고 판매자 답변을 기다리는 이관글만, 연락처는 버린다", () => {
  const r = fromCenter([
    { inquiryId: 5, inquiryStatus: "progress", itemName: "사과", content: "상담이력", buyerPhone: "010-1", replies: [{ answerId: 7, partnerTransferStatus: "answered", content: "옛 글" }, { answerId: 8, partnerTransferStatus: "requestAnswer", content: "반품 문의" }] },
    { inquiryId: 6, inquiryStatus: "complete", replies: [{ answerId: 9, partnerTransferStatus: "requestAnswer" }] },
    { inquiryId: 7, inquiryStatus: "progress", replies: [{ answerId: 10, partnerTransferStatus: "answered" }] },
  ] as Parameters<typeof fromCenter>[0]);
  assert.deepEqual(r, [{ key: "center:5", kind: "center", id: "5", parentAnswerId: "8", product: "사과", question: "반품 문의", at: "" }]);
  assert.ok(!JSON.stringify(r).includes("010"));
});

test("cleanReply · 프롬프트", () => {
  assert.equal(cleanReply(" 안녕\r\n하세요 "), "안녕\n하세요");
  assert.equal(cleanReply("가".repeat(1200)).length, 1000);
  assert.ok(csAutoPrompt({ ...DEFAULT_CS_SETTINGS, info: "출고: 평일 오후 2시" }).includes("출고: 평일 오후 2시"));
});

test("빈칸 표시가 남은 답변은 막는다", async () => {
  const { BLANK } = await import("./coupangCs.ts");
  assert.ok(BLANK.test("크기는 [확인: 크기] 정도입니다"));
  assert.ok(!BLANK.test("[주문 상품] 안내"));
});

test("말투마다 다른 지시가 들어가고, 모르는 말투는 정중하게", async () => {
  const { SELLER_TONES } = await import("./coupangCs.ts");
  const prompts = SELLER_TONES.map((x) => csAutoPrompt({ ...DEFAULT_CS_SETTINGS, tone: x.id }));
  assert.equal(new Set(prompts).size, SELLER_TONES.length);
  assert.equal(csAutoPrompt({ ...DEFAULT_CS_SETTINGS, tone: "old" as never }), prompts[0]);
});
