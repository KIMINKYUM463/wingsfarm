import assert from "node:assert/strict";
import { test } from "node:test";
import { courierCode, DEFAULT_SETTINGS, dueSlots, jobsFromSheets, parseTrackingSheet } from "./autoOrder.ts";
import type { WingOrderSheet } from "./coupangWing.ts";

const sheet = (box: string, vendorItemId: string, shipping = 1, cancel = 0): WingOrderSheet => ({
  shipmentBoxId: box,
  orderId: `o${box}`,
  status: "ACCEPT",
  orderer: { name: "주문자" },
  receiver: { name: "홍길동", safeNumber: "0502-1234-5678", addr1: "서울 강남구", addr2: "1층", postCode: "06236" },
  orderItems: [{ vendorItemId, sellerProductName: "사과", sellerProductItemName: "5kg", shippingCount: shipping, cancelCount: cancel }],
});

test("jobsFromSheets: 묶음배송 하나로, 전부 취소된 건 빼고, 받는 분 정보는 없이", () => {
  const jobs = jobsFromSheets([sheet("B1", "111", 2), sheet("B1", "111"), sheet("B2", "222", 1, 1)], "now");
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0].items, [{ vendorItemId: "111", name: "사과 / 5kg", qty: 2 }]);
  assert.ok(!JSON.stringify(jobs).includes("홍길동"));
});

test("parseTrackingSheet: 머리글 찾기 · 빈 운송장·중복 건너뜀 · 주문번호 열 없으면 안내", () => {
  const rows = [
    ["배송 목록"],
    ["거래처 주문번호", "수령인", "택배사", "운송장번호"],
    ["767207533297683", "가", "CJ대한통운", "6890-1234-5678"],
    ["767207533297683", "가", "CJ대한통운", "689012345678"],
    ["111", "나", "", ""],
  ];
  assert.deepEqual(parseTrackingSheet(rows).rows, [{ box: "767207533297683", courier: "CJ대한통운", invoice: "689012345678", name: "가", phone: "" }]);
  assert.ok(parseTrackingSheet([["상품", "운송장번호"]]).error);
  // 주문번호 없이 수령인+연락처만 있어도 읽는다
  assert.deepEqual(parseTrackingSheet([["수령인", "수령인 연락처1", "택배사", "운송장번호"], ["홍길동", "0502-1234-5678", "CJ", "111"]]).rows, [{ box: "", courier: "CJ", invoice: "111", name: "홍길동", phone: "0502-1234-5678" }]);
  assert.deepEqual(parseTrackingSheet([["주문번호", "묶음배송번호", "송장번호"], ["301", "767", "123"]]).rows[0].box, "767");
});

test("courierCode: 거래처 택배사 이름을 쿠팡 코드로", () => {
  assert.equal(courierCode("CJ대한통운"), "CJGLS");
  assert.equal(courierCode("롯데택배"), "HYUNDAI");
  assert.equal(courierCode("우체국택배"), "EPOST");
  assert.equal(courierCode("이상한택배"), "");
});

test("dueSlots: 꺼진 예약은 안 돌고, 지난 시각 중 오늘 안 돈 것만", () => {
  const settings = { ...DEFAULT_SETTINGS, orderOn: true, orderTimes: ["08:00", "14:00", "20:00"] };
  const now = { date: "2026-12-21", time: "19:00" };
  assert.deepEqual(dueSlots(settings, {}, now), ["order@08:00", "order@14:00"]);
  assert.deepEqual(dueSlots(settings, { "order@08:00": "2026-12-21" }, now), ["order@14:00"]);
  assert.deepEqual(dueSlots({ ...settings, orderOn: false }, {}, now), []);
});
