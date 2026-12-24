import assert from "node:assert/strict";
import { test } from "node:test";
import { adminplusRows, courierCode, needsSheet, pickJob, DEFAULT_SETTINGS, dueSlots, isShown, jobsFromSheets, parseTrackingSheet } from "./autoOrder.ts";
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

test("adminplusRows: 고른 묶음배송만, 취소된 상품은 빼고, 거래처 주문번호 = 묶음배송번호", () => {
  const rows = adminplusRows([sheet("B1", "111", 3), sheet("B1", "111", 3), sheet("B2", "222"), sheet("B3", "333", 1, 1)], new Set(["B1", "B3"]));
  assert.equal(rows.length, 2);
  assert.equal(rows[0][0], "거래처 주문번호");
  assert.deepEqual(rows[1], ["B1", "사과", "5kg", "3", "주문자", "홍길동", "0502-1234-5678", "", "06236", "서울 강남구", "1층", ""]);
});

test("needsSheet: 이미 엑셀로 받았거나 숨긴 주문은 다시 발주하지 않는다", () => {
  const [j] = jobsFromSheets([sheet("B1", "111")], "now");
  assert.ok(needsSheet(j));
  assert.ok(!needsSheet({ ...j, sentAt: "now" }));
  assert.ok(!needsSheet({ ...j, hidden: true }));
  assert.ok(!needsSheet({ ...j, state: "invoiced" }));
});

test("parseTrackingSheet: 머리글 찾기 · 빈 운송장·중복 건너뜀 · 주문번호 열 없으면 안내", () => {
  const rows = [
    ["배송 목록"],
    ["거래처 주문번호", "수령인", "택배사", "운송장번호"],
    ["767207533297683", "가", "CJ대한통운", "6890-1234-5678"],
    ["767207533297683", "가", "CJ대한통운", "689012345678"],
    ["111", "나", "", ""],
  ];
  assert.deepEqual(parseTrackingSheet(rows).rows, [{ box: "767207533297683", courier: "CJ대한통운", invoice: "689012345678", name: "가", phone: "", product: "" }]);
  assert.ok(parseTrackingSheet([["상품", "운송장번호"]]).error);
  // 주문번호 없이 수령인+연락처만 있어도 읽는다
  assert.deepEqual(parseTrackingSheet([["수령인", "수령인 연락처1", "택배사", "운송장번호"], ["홍길동", "0502-1234-5678", "CJ", "111"]]).rows, [{ box: "", courier: "CJ", invoice: "111", name: "홍길동", phone: "0502-1234-5678", product: "" }]);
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

test("pickJob: 한 주문이 두 상자로 나뉘면 상품명으로 나눠 넣고, 같은 상자 추가 송장은 건너뜀", () => {
  const job = (box: string, name: string) => ({ box, orderId: "O1", items: [{ vendorItemId: box, name, qty: 1 }], state: "new" as const, at: "", updated: "" });
  const apple = job("111", "꿀사과 / 1개 5kg 가정용");
  const pear = job("222", "신고배 / 3kg");
  const open = new Set(["111", "222"]);
  const row = (product: string, invoice: string) => ({ box: "O1", courier: "CJ", invoice, name: "", phone: "", product });
  const taken = new Set<string>();
  // 엑셀에 배가 먼저 와도 배 상자로
  const first = pickJob(row("청송 신고배 3kg", "B"), [apple, pear], open, taken);
  assert.equal(first?.box, "222");
  taken.add("222");
  assert.equal(pickJob(row("꿀사과 5kg 가정용", "A"), [apple, pear], open, taken)?.box, "111");
  taken.add("111");
  // 두 상자 다 받았으면 더 넣지 않는다
  assert.equal(pickJob(row("꿀사과", "C"), [apple, pear], open, taken), undefined);
  // 이미 출고된 주문이면 그 주문을 돌려줘 '이미 끝남'으로 처리하게
  assert.equal(pickJob(row("", "D"), [apple], new Set(), new Set())?.box, "111");
});

test("isShown: 숨긴 주문은 안 보이고, 송장 입력에 문제가 생기면 다시 보인다", () => {
  const [job] = jobsFromSheets([sheet("B1", "111")], "now");
  assert.equal(isShown(job), true);
  assert.equal(isShown({ ...job, hidden: true }), false);
  assert.equal(isShown({ ...job, hidden: true, state: "check" }), true);
});
