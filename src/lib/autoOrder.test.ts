import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDrafts, courierCode, DEFAULT_SETTINGS, dueSlots, type Job } from "./autoOrder.ts";
import type { WingOrderSheet } from "./coupangWing.ts";

const sheet = (box: string, vendorItemId: string, shipping = 1, cancel = 0): WingOrderSheet => ({
  shipmentBoxId: box,
  orderId: `o${box}`,
  status: "ACCEPT",
  receiver: { name: "홍길동", safeNumber: "0502-1234-5678", addr1: "서울 강남구", addr2: "1층", postCode: "06236" },
  orderItems: [{ vendorItemId, sellerProductName: "사과", sellerProductItemName: "5kg", shippingCount: shipping, cancelCount: cancel }],
});

test("buildDrafts: 연결된 옵션은 수량×연결수량으로 발주, 연결 안 된 건 unmatched, 이미 발주된 건 건너뜀", () => {
  const matches = { "111": { label: "사과 5kg", code: "100", optionCode: "7", name: "사과", option: "5kg", qty: 2 } };
  const jobs: Record<string, Job> = { B3: { box: "B3", orderId: "oB3", items: [], state: "ordered", at: "x", updated: "x" } };
  const out = buildDrafts([sheet("B1", "111", 3), sheet("B2", "222"), sheet("B3", "111"), sheet("B1", "111"), sheet("B4", "111", 1, 1)], matches, jobs, "now");
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].order?.items, [{ code: "100", optionCode: "7", qty: 6 }]);
  assert.equal(out[0].order?.receiver.phone, "0502-1234-5678");
  assert.equal(out[1].job.state, "unmatched");
  assert.equal(out[1].order, undefined);
  // 저장되는 job에는 받는 분 정보가 없다
  assert.ok(!JSON.stringify(out.map((d) => d.job)).includes("홍길동"));
});

test("courierCode: 거래처 택배사 이름 → 쿠팡 코드", () => {
  assert.equal(courierCode("CJ대한통운"), "CJGLS");
  assert.equal(courierCode("CJ 대한 통운"), "CJGLS");
  assert.equal(courierCode("롯데택배(구 현대)"), "HYUNDAI");
  assert.equal(courierCode("우체국"), "EPOST");
  assert.equal(courierCode("모르는택배"), "");
});

test("dueSlots: 꺼진 예약은 안 돌고, 지난 시각 중 오늘 안 돈 것만", () => {
  const settings = { ...DEFAULT_SETTINGS, orderOn: true, invoiceOn: true, invoiceTimes: ["18:00", "21:00"] };
  const now = { date: "2026-12-21", time: "19:00" };
  assert.deepEqual(dueSlots(settings, {}, now).map((d) => d.slot), ["order@08:00", "invoice@18:00"]);
  assert.deepEqual(dueSlots(settings, { "order@08:00": "2026-12-21" }, now).map((d) => d.slot), ["invoice@18:00"]);
  assert.deepEqual(dueSlots({ ...settings, orderOn: false, invoiceOn: false }, {}, now), []);
});

test("buildDrafts: 윙스팜에서 등록한 상품은 등록상품ID 연결로 자동 발주", () => {
  const s = sheet("B9", "999");
  s.orderItems![0].sellerProductId = 555;
  const links = { "555": { label: "사과", code: "200", optionCode: "", name: "사과", option: "", qty: 1 } };
  const [d] = buildDrafts([s], {}, {}, "now", links);
  assert.deepEqual(d.order?.items, [{ code: "200", optionCode: "", qty: 1 }]);
});
