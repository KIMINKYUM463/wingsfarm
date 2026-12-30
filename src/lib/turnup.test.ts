import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasOf, optionFor, phoneOf, turnupOrders } from "./turnup.ts";
import type { WingOrderSheet } from "./coupangWing.ts";

test("포털과 같은 규칙으로 별칭을 만들고 연결된 옵션을 찾는다 (품절 제외)", () => {
  assert.equal(aliasOf("제주 감귤 / 5키로 (특)"), "제주감귤5kg특");
  const options = [
    { id: "o1", productName: "감귤", name: "5kg", price: 15000 },
    { id: "o2", productName: "키위", name: "2kg", price: 9000, soldOut: true },
  ];
  const mappings = [
    { alias: aliasOf("제주 감귤 / 5kg"), optionId: "o1" },
    { alias: aliasOf("골드키위 / 2kg"), optionId: "o2" },
  ];
  assert.equal(optionFor("제주 감귤 / 5kg", options, mappings)?.id, "o1");
  assert.equal(optionFor("골드키위 / 2kg", options, mappings), undefined);
  assert.equal(optionFor("사과 / 3kg", options, mappings), undefined);
});

test("묶음배송 하나를 턴업 주문 하나로, 연결 안 된 상품이 있으면 묶음째 뺀다", () => {
  const sheet = (box: number, items: [string, number][]): WingOrderSheet =>
    ({
      shipmentBoxId: box,
      orderId: box + 1,
      receiver: { name: "홍길동", safeNumber: "050-1234-5678", postCode: "12345", addr1: "서울 송파구", addr2: "101호" },
      parcelPrintMessage: "문앞",
      orderItems: items.map(([n, q]) => ({ vendorItemId: 1, sellerProductName: n, sellerProductItemName: "5kg", shippingCount: q, cancelCount: 0, holdCountForCancel: 0 })),
    }) as unknown as WingOrderSheet;
  const ids: Record<string, string> = { "감귤 / 5kg": "o1" };
  const { orders, missing } = turnupOrders([sheet(1, [["감귤", 2]]), sheet(1, [["감귤", 2]]), sheet(2, [["감귤", 1], ["사과", 1]]), sheet(3, [["감귤", 1]])], new Set(["1", "2"]), (n) => ids[n], "2026-12-24");
  assert.equal(orders.length, 1);
  assert.deepEqual(missing, ["2"]);
  assert.equal(orders[0].externalId, "1");
  assert.equal(orders[0].addressDetail, "101호");
  assert.deepEqual(orders[0].items, [{ optionId: "o1", qty: 2, externalName: "감귤 / 5kg" }]);
});

test("휴대폰 번호를 먼저 쓰고, 포털 형식으로 하이픈을 넣는다", () => {
  assert.equal(phoneOf("01012345678", "050412345678"), "010-1234-5678");
  assert.equal(phoneOf(undefined, "0504-1234-5678"), "0504-1234-5678");
  assert.equal(phoneOf(undefined, "050233888410"), "0502-3388-8410");
  assert.equal(phoneOf("0502 3388 8410"), "0502-3388-8410");
  assert.equal(phoneOf("0101234567"), "010-123-4567");
  assert.equal(phoneOf(undefined, undefined), "");
});
