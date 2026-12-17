import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dateChunks, money, summarizeOrderSheets, toIsoDate, totalSalesView, type WingOrderSheet } from "./coupangWing.ts";

describe("쿠팡 윙 매출 집계", () => {
  it("보고서 날짜 형식을 YYYY-MM-DD로 맞춘다", () => {
    assert.equal(toIsoDate("20261020"), "2026-10-20");
    assert.equal(toIsoDate("2026.10.5"), "2026-10-05");
    assert.equal(toIsoDate("2026/10/20 (화)"), "2026-10-20");
    assert.equal(toIsoDate("합계"), null);
    assert.equal(toIsoDate("20261320"), null);
  });

  it("기간을 30일씩 끊는다 (양 끝 포함)", () => {
    assert.deepEqual(dateChunks("2026-10-01", "2026-10-14"), [["2026-10-01", "2026-10-14"]]);
    assert.deepEqual(dateChunks("2026-09-01", "2026-10-31"), [
      ["2026-09-01", "2026-09-30"],
      ["2026-10-01", "2026-10-30"],
      ["2026-10-31", "2026-10-31"],
    ]);
  });

  it("금액은 숫자·{units} 둘 다 읽는다", () => {
    assert.equal(money(19900), 19900);
    assert.equal(money({ units: 19900, nanos: 0 }), 19900);
    assert.equal(money(null), 0);
  });

  it("주문일 기준으로 취소 수량을 빼고, 같은 배송번호는 한 번만 센다", () => {
    const sheets: WingOrderSheet[] = [
      {
        shipmentBoxId: 1,
        orderId: 11,
        orderedAt: "2026-10-20T09:10:00+09:00",
        orderItems: [{ sellerProductName: "홍게 2kg", salesPrice: { units: 30000 }, shippingCount: 2, cancelCount: 1 }],
      },
      { shipmentBoxId: 1, orderId: 11, orderedAt: "2026-10-20T09:10:00+09:00", orderItems: [{ sellerProductName: "홍게 2kg", salesPrice: 30000, shippingCount: 2 }] },
      { shipmentBoxId: 2, orderId: 12, orderedAt: "2026-10-21T23:59:00+09:00", orderItems: [{ vendorItemName: "사과 5kg", salesPrice: 25000, shippingCount: 1 }] },
      { shipmentBoxId: 3, orderId: 13, orderedAt: "2026-10-21T10:00:00+09:00", orderItems: [{ sellerProductName: "홍게 2kg", salesPrice: 30000, shippingCount: 1, holdCountForCancel: 1 }] },
      { shipmentBoxId: 4, orderId: 14, orderedAt: "2026-10-22T00:00:01+09:00", orderItems: [{ sellerProductName: "홍게 2kg", salesPrice: 30000, shippingCount: 1 }] },
    ];
    const s = summarizeOrderSheets(sheets, "2026-10-20", "2026-10-21");
    assert.deepEqual(s.total, { sales: 55000, orders: 2, units: 2 });
    assert.deepEqual(s.days, [
      { date: "2026-10-20", sales: 30000, orders: 1 },
      { date: "2026-10-21", sales: 25000, orders: 1 },
    ]);
    assert.deepEqual(s.products.map((p) => p.name), ["홍게 2kg", "사과 5kg"]);
  });

  it("전체 매출 대비 광고비를 광고 전 이익률과 비교한다", () => {
    // 손익분기 ROAS 400% → 이익률 25%. 광고비 100만 / 전체 매출 500만 = 20% → 감당 가능
    const v = totalSalesView(1_000_000, 3_000_000, 5_000_000, 400);
    assert.equal(v.tacos, 0.2);
    assert.equal(v.limit, 0.25);
    assert.equal(v.adShare, 0.6);
    assert.equal(v.organic, 2_000_000);
    assert.equal(v.healthy, true);
    assert.equal(totalSalesView(1_000_000, 0, 0, 400).healthy, null);
  });
});

describe("쿠팡 발주서 → 주문 표", () => {
  it("발주서 도우미가 머리글을 모두 알아보고, 중복·전부 취소된 상품을 뺀다", async () => {
    const { orderSheetsToTable } = await import("./coupangWing.ts");
    const { detectMapping, missingRequired, toOrders } = await import("./orders.ts");
    const sheet: WingOrderSheet = {
      orderId: 2001,
      shipmentBoxId: 9001,
      orderer: { name: "김주문" },
      receiver: { name: "이받음", safeNumber: "0503-1234-5678", addr1: "서울 강남구 테헤란로 1", addr2: "101호", postCode: "06236" },
      parcelPrintMessage: "문 앞",
      orderItems: [
        { sellerProductName: "청송 사과", sellerProductItemName: "5kg", externalVendorSkuCode: "AP-5", shippingCount: 2, orderPrice: 50000 },
        { sellerProductName: "청송 사과", sellerProductItemName: "10kg", shippingCount: 1, cancelCount: 1, salesPrice: 40000 },
      ],
    };
    const table = orderSheetsToTable([sheet, sheet]);
    assert.equal(table.length, 2);

    const mapping = detectMapping(table[0]);
    assert.deepEqual(missingRequired(mapping), []);
    const [order] = toOrders(table.slice(1), mapping);
    assert.equal(order.orderNo, "2001");
    assert.equal(order.receiver, "이받음");
    assert.equal(order.phone, "0503-1234-5678");
    assert.equal(order.address, "서울 강남구 테헤란로 1 101호");
    assert.equal(order.zipcode, "06236");
    assert.equal(order.productName, "청송 사과");
    assert.equal(order.optionName, "5kg");
    assert.equal(order.skuCode, "AP-5");
    assert.equal(order.qty, 2);
    assert.equal(order.message, "문 앞");
    assert.equal(order.orderer, "김주문");
    assert.equal(order.channel, "쿠팡");
    assert.equal(order.payAmount, 50000);
  });
});

describe("공급처 송장 회신 → 쿠팡 송장 등록", () => {
  // 실제 거래처 회신 양식(어드민플러스)의 머리글 순서 그대로
  const REPLY_HEADERS = ["주문일자", "어드민플러스주문번호", "상품주문번호", "거래처주문번호", "상품명", "옵션", "수량", "주문자", "주문자연락처1", "주문자연락처2", "수령인", "수령인연락처2", "수령인연락처1", "우편번호", "주소", "배송메모", "택배사", "운송장번호", "단가", "공급가", "배송비", "주문상태"];
  const reply = (orderNo: string, name: string, courier: string, invoice: string) =>
    ["2026-12-15", "X1", "X1-123", orderNo, "오징어", "", "1", name, "0502-0000-1111", "", name, "", "0502-0000-1111", "00000", "주소", "", courier, invoice, "1000", "1000", "0", "배송완료"];

  it("거래처주문번호로 맞추고, 상자 단위로 쿠팡 요청을 만들며 애매한 상자는 뺀다", async () => {
    const { orderSheetsToTable, buildWingInvoices } = await import("./coupangWing.ts");
    const { detectMapping, detectInvoiceMapping, toOrders, matchInvoices } = await import("./orders.ts");
    const box = (shipmentBoxId: string, orderId: string, status: string, name: string, items: string[]): WingOrderSheet => ({
      shipmentBoxId,
      orderId,
      status,
      receiver: { name, safeNumber: "0502-0000-1111", addr1: "주소" },
      orderItems: items.map((vendorItemId) => ({ vendorItemId, sellerProductName: "오징어", sellerProductItemName: vendorItemId, shippingCount: 1 })),
    });
    const table = orderSheetsToTable([
      box("640000000000000001", "2100000000001", "ACCEPT", "김*수", ["111", "112"]), // 상품 2개 한 상자, 이름 가림
      box("640000000000000002", "2100000000002", "INSTRUCT", "박영희", ["121"]),
      box("640000000000000003", "2100000000003", "INSTRUCT", "이민호", ["131"]), // 회신 없음
      box("640000000000000004", "2100000000004", "INSTRUCT", "최하나", ["141"]), // 모르는 택배사
    ]);
    const orders = toOrders(table.slice(1), detectMapping(table[0]));
    const mapping = detectInvoiceMapping(REPLY_HEADERS);
    assert.equal(mapping.orderNo, 3, "거래처주문번호를 주문번호로");
    assert.equal(mapping.phone, 12, "수령인연락처1을 연락처로");

    const { results } = matchInvoices(
      orders,
      [reply("2100000000001", "김민수", "CJ대한통운", "602086386750"), reply("2100000000002", "박영희", "롯데", "300000010634"), reply("2100000000004", "최하나", "무슨택배", "1234567890")],
      mapping,
    );
    assert.deepEqual(results.map((r) => r.status), ["ok", "ok", "ok", "missing", "ok"]);

    const { items, skipped, coupang } = buildWingInvoices(results, table[0]);
    assert.equal(coupang, true);
    assert.deepEqual(items, [
      { shipmentBoxId: "640000000000000001", orderId: "2100000000001", vendorItemId: "111", deliveryCompanyCode: "CJGLS", invoiceNumber: "602086386750", accept: true },
      { shipmentBoxId: "640000000000000001", orderId: "2100000000001", vendorItemId: "112", deliveryCompanyCode: "CJGLS", invoiceNumber: "602086386750", accept: true },
      { shipmentBoxId: "640000000000000002", orderId: "2100000000002", vendorItemId: "121", deliveryCompanyCode: "HYUNDAI", invoiceNumber: "300000010634", accept: false },
    ]);
    assert.equal(skipped.length, 2);
    assert.match(skipped.find((s) => s.label.startsWith("이민호"))!.reason, /회신 없는/);
    assert.match(skipped.find((s) => s.label.startsWith("최하나"))!.reason, /택배사 코드/);
  });

  it("쿠팡 주문이 아니면(묶음배송번호·옵션ID 열 없음) 보내지 않는다", async () => {
    const { buildWingInvoices } = await import("./coupangWing.ts");
    assert.equal(buildWingInvoices([], ["주문번호", "수취인명"]).coupang, false);
  });

  it("18자리 배송번호를 자릿수 그대로 읽고 정수로 보낸다", async () => {
    const { parseIds, stringifyIds } = await import("./server/coupangWing.ts");
    const parsed = parseIds('{"data":[{"shipmentBoxId":640000000000000001,"orderId":2100000000001}]}') as { data: { shipmentBoxId: string }[] };
    assert.equal(parsed.data[0].shipmentBoxId, "640000000000000001");
    assert.equal(
      stringifyIds({ vendorId: "A1", shipmentBoxIds: ["640000000000000001", "640000000000000002"], dto: [{ shipmentBoxId: "640000000000000001", invoiceNumber: "602086386750" }] }),
      '{"vendorId":"A1","shipmentBoxIds":[640000000000000001,640000000000000002],"dto":[{"shipmentBoxId":640000000000000001,"invoiceNumber":"602086386750"}]}',
    );
  });
});
