/**
 * 쿠팡 윙 Open API "발주서 목록 조회(일단위 페이징)"로 광고 기간의 실제 쿠팡 매출을 구한다.
 * 광고 보고서 ROAS는 광고를 거친 주문만 세므로, 전체 매출 대비 광고비(TACoS)로 보완한다.
 * 서버 전용 코드(서명·호출)는 lib/server/coupangWing.ts — 여기는 브라우저에서도 쓰는 계산만 둔다.
 */

/** 금액 — 문서 버전에 따라 숫자 또는 { units, nanos } */
type Money = number | { units?: number; nanos?: number } | null | undefined;

export interface WingOrderItem {
  /** 옵션ID (송장 등록에 필요) */
  vendorItemId?: number | string;
  /** 등록상품ID — 윙스팜에서 등록한 상품이면 자동 발주 연결에 쓴다 */
  sellerProductId?: number | string;
  sellerProductName?: string;
  /** 옵션명 */
  sellerProductItemName?: string;
  vendorItemName?: string;
  /** 판매자가 등록한 상품코드 */
  externalVendorSkuCode?: string;
  /** 결제금액(수량 반영) */
  orderPrice?: Money;
  shippingCount?: number;
  cancelCount?: number;
  holdCountForCancel?: number;
  salesPrice?: Money;
}

/** 배송번호는 18자리라 숫자로 읽으면 끝자리가 틀어진다 — 서버가 문자열로 바꿔 넘긴다 */
export interface WingOrderSheet {
  shipmentBoxId?: number | string;
  orderId: number | string;
  /** ACCEPT 결제완료 · INSTRUCT 상품준비중 … */
  status?: string;
  orderedAt?: string;
  paidAt?: string;
  orderItems?: WingOrderItem[];
  orderer?: { name?: string };
  receiver?: { name?: string; safeNumber?: string; receiverNumber?: string; addr1?: string; addr2?: string; postCode?: string };
  parcelPrintMessage?: string;
}

export interface WingDay {
  date: string;
  sales: number;
  orders: number;
}

export interface WingProduct {
  name: string;
  sales: number;
  units: number;
}

export interface WingSales {
  from: string;
  to: string;
  total: { sales: number; orders: number; units: number };
  days: WingDay[];
  products: WingProduct[];
}

export type WingSalesResponse = { configured: false } | { configured: true; error: string } | ({ configured: true } & WingSales);

/** 취소된 주문은 별도 API로 빠지므로 이 상태들을 모두 돌면 살아 있는 주문 전부 */
export const ORDER_STATUSES = ["ACCEPT", "INSTRUCT", "DEPARTURE", "DELIVERING", "FINAL_DELIVERY", "NONE_TRACKING"] as const;
/** 문서상 한 번에 최대 31일 — 경계 해석 차이를 피해 30일씩 나눈다 */
export const MAX_RANGE_DAYS = 30;

export const money = (v: Money) => (typeof v === "number" ? v : (v?.units ?? 0) + (v?.nanos ?? 0) / 1e9);

/** "20261020" · "2026-10-20" · "2026.10.20" · "2026/10/20 (월)" → "2026-10-20" */
export function toIsoDate(value: string): string | null {
  const m = value.trim().match(/^(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})/);
  if (!m) return null;
  const [, y, mo, d] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

export const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** [from, to]를 최대 MAX_RANGE_DAYS일씩 끊는다 (양 끝 포함) */
export function dateChunks(from: string, to: string, maxDays = MAX_RANGE_DAYS): [string, string][] {
  const chunks: [string, string][] = [];
  for (let start = from; start <= to; start = addDays(start, maxDays)) {
    const end = addDays(start, maxDays - 1);
    chunks.push([start, end < to ? end : to]);
  }
  return chunks;
}

const liveUnits = (item: WingOrderItem) => Math.max(0, (item.shippingCount ?? 0) - (item.cancelCount ?? 0) - (item.holdCountForCancel ?? 0));

/**
 * 발주서 → 주문일(한국 시간) 기준 매출. 매출 = 개당 판매가 × (주문 수량 − 취소·환불대기 수량).
 * 상태별로 따로 받은 목록을 합치므로 같은 배송번호는 한 번만 센다.
 */
export function summarizeOrderSheets(sheets: WingOrderSheet[], from: string, to: string): WingSales {
  const seen = new Set<string>();
  const days = new Map<string, WingDay>();
  const products = new Map<string, WingProduct>();
  const total = { sales: 0, orders: 0, units: 0 };

  for (const sheet of sheets) {
    const id = String(sheet.shipmentBoxId ?? sheet.orderId);
    const date = (sheet.orderedAt || sheet.paidAt || "").slice(0, 10);
    if (seen.has(id) || date < from || date > to) continue;
    seen.add(id);

    let sheetSales = 0;
    for (const item of sheet.orderItems ?? []) {
      const units = liveUnits(item);
      if (!units) continue;
      const sales = money(item.salesPrice) * units;
      const name = item.sellerProductName || item.vendorItemName || "(상품명 없음)";
      const p = products.get(name) ?? { name, sales: 0, units: 0 };
      products.set(name, { name, sales: p.sales + sales, units: p.units + units });
      sheetSales += sales;
      total.units += units;
    }
    if (!sheetSales) continue;
    const day = days.get(date) ?? { date, sales: 0, orders: 0 };
    days.set(date, { date, sales: day.sales + sheetSales, orders: day.orders + 1 });
    total.sales += sheetSales;
    total.orders += 1;
  }

  return {
    from,
    to,
    total,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    products: [...products.values()].sort((a, b) => b.sales - a.sales),
  };
}

/**
 * 광고비를 전체 매출과 비교.
 * - tacos: 광고비 ÷ 쿠팡 전체 매출
 * - limit: 광고비로 써도 되는 매출 비율 = 1 ÷ 손익분기 ROAS (광고비 빼기 전 이익률)
 */
export function totalSalesView(adCost: number, adRevenue: number, totalSales: number, breakEvenRoas: number) {
  const tacos = totalSales > 0 ? adCost / totalSales : null;
  const limit = breakEvenRoas > 0 ? 100 / breakEvenRoas : null;
  return {
    tacos,
    limit,
    adShare: totalSales > 0 ? Math.min(1, adRevenue / totalSales) : null,
    organic: Math.max(0, totalSales - adRevenue),
    healthy: tacos !== null && limit !== null ? tacos <= limit : null,
  };
}

// ── 발주 자동화: 새 주문 가져오기 ─────────────────────────────

/** 발주할 주문 = 결제완료(ACCEPT)·상품준비중(INSTRUCT) */
export const NEW_ORDER_STATUSES = ["ACCEPT", "INSTRUCT"] as const;

/** lib/orders.ts가 그대로 알아보는 머리글 (쿠팡 주문 엑셀과 같은 순서·이름) */
export const WING_ORDER_HEADERS = ["주문번호", "묶음배송번호", "판매채널", "구매자명", "수취인명", "수취인연락처", "우편번호", "수취인주소", "상품명", "옵션명", "판매자상품코드", "수량", "배송메시지", "결제금액", "옵션ID", "쿠팡상태"];

/**
 * 발주서 목록 → 주문 표(첫 줄 머리글, 상품 한 줄씩). 발주서 도우미가 마켓 엑셀과 똑같이 처리한다.
 * 상태별로 따로 받은 목록을 합치므로 같은 배송번호는 한 번만, 전부 취소된 상품은 뺀다.
 */
export function orderSheetsToTable(sheets: WingOrderSheet[]): string[][] {
  const seen = new Set<string>();
  const rows: string[][] = [WING_ORDER_HEADERS];
  for (const sheet of sheets) {
    const id = String(sheet.shipmentBoxId ?? sheet.orderId);
    if (seen.has(id)) continue;
    seen.add(id);
    const r = sheet.receiver ?? {};
    for (const item of sheet.orderItems ?? []) {
      const units = liveUnits(item);
      if (!units) continue;
      const paid = money(item.orderPrice) || money(item.salesPrice) * units;
      rows.push([
        String(sheet.orderId),
        String(sheet.shipmentBoxId ?? ""),
        "쿠팡",
        sheet.orderer?.name ?? "",
        r.name ?? "",
        r.safeNumber || r.receiverNumber || "",
        r.postCode ?? "",
        [r.addr1, r.addr2].filter(Boolean).join(" "),
        item.sellerProductName || item.vendorItemName || "",
        item.sellerProductItemName ?? "",
        item.externalVendorSkuCode ?? "",
        String(units),
        sheet.parcelPrintMessage ?? "",
        paid ? String(Math.round(paid)) : "",
        String(item.vendorItemId ?? ""),
        sheet.status ?? "",
      ]);
    }
  }
  return rows;
}

export type WingOrdersResponse = { configured: false } | { configured: true; error: string } | { configured: true; from: string; to: string; rows: string[][] };

// ── 송장 등록: 공급처 회신 → 쿠팡 송장업로드 ─────────────────────

/** 쿠팡 택배사 코드 (developers.coupang.com 물류 정보 → 택배사 코드). 롯데택배는 HYUNDAI */
export const COUPANG_COURIER_CODES: Record<string, string> = {
  CJ대한통운: "CJGLS",
  롯데택배: "HYUNDAI",
  한진택배: "HANJIN",
  우체국택배: "EPOST",
  로젠택배: "KGB",
  경동택배: "KDEXP",
  대신택배: "DAESIN",
  일양로지스: "ILYANG",
  합동택배: "HDEXP",
  천일택배: "CHUNIL",
};

/** 쿠팡에 보낼 상품 한 줄 (ID는 자릿수 보존을 위해 문자열) */
export interface WingInvoiceItem {
  shipmentBoxId: string;
  orderId: string;
  vendorItemId: string;
  deliveryCompanyCode: string;
  invoiceNumber: string;
  /** 결제완료면 송장 전에 상품준비중 처리가 먼저 필요 */
  accept: boolean;
}

export interface WingInvoiceBox {
  shipmentBoxId: string;
  label: string;
  ok: boolean;
  message: string;
}

export type WingInvoiceResponse = { configured: false } | { configured: true; error: string } | { configured: true; boxes: WingInvoiceBox[] };

/** 송장 매칭 결과 한 줄 (lib/orders.ts InvoiceResult와 같은 모양) */
interface MatchedInvoice {
  order: { orderNo: string; productName: string; optionName: string; receiver: string; raw: string[] };
  courier: string;
  invoice: string;
  status: "ok" | "check" | "missing";
}

/**
 * 송장 매칭 결과 → 쿠팡 송장업로드 요청 줄.
 * 쿠팡은 묶음배송번호 단위로 받으므로 상자 안 상품이 모두 같은 송장으로 준비됐을 때만 보낸다(분리배송은 다루지 않음).
 * 주문 표에 묶음배송번호·옵션ID 열이 없으면(쿠팡 주문이 아니면) 아무것도 보내지 않는다.
 */
export function buildWingInvoices(results: MatchedInvoice[], headers: string[]) {
  const col = (name: string) => headers.indexOf(name);
  const [boxCol, orderCol, itemCol, statusCol] = [col("묶음배송번호"), col("주문번호"), col("옵션ID"), col("쿠팡상태")];
  if (boxCol < 0 || orderCol < 0 || itemCol < 0) return { items: [] as WingInvoiceItem[], skipped: [] as { label: string; reason: string }[], coupang: false };

  const boxes = new Map<string, MatchedInvoice[]>();
  for (const r of results) {
    const box = r.order.raw[boxCol] ?? "";
    if (box) boxes.set(box, [...(boxes.get(box) ?? []), r]);
  }

  const items: WingInvoiceItem[] = [];
  const skipped: { label: string; reason: string }[] = [];
  for (const [box, rows] of boxes) {
    const label = `${rows[0].order.receiver} · ${rows.map((r) => [r.order.productName, r.order.optionName].filter(Boolean).join(" ")).join(", ")}`;
    const invoices = new Set(rows.map((r) => r.invoice));
    const code = COUPANG_COURIER_CODES[rows[0].courier];
    const reason = rows.some((r) => r.status !== "ok")
      ? "확인 필요·회신 없는 상품이 같은 상자에 있음"
      : invoices.size > 1
        ? "한 상자에 송장이 여러 개(분리배송) — 쿠팡 윙에서 직접"
        : !code
          ? `쿠팡에서 쓰는 택배사 코드를 모름(${rows[0].courier || "택배사 없음"})`
          : "";
    if (reason) {
      skipped.push({ label, reason });
      continue;
    }
    for (const r of rows) {
      items.push({
        shipmentBoxId: box,
        orderId: r.order.raw[orderCol] ?? "",
        vendorItemId: r.order.raw[itemCol] ?? "",
        deliveryCompanyCode: code,
        invoiceNumber: r.invoice,
        accept: (r.order.raw[statusCol] ?? "") === "ACCEPT",
      });
    }
  }
  return { items, skipped, coupang: true };
}
