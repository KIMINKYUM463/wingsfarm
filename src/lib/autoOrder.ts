/**
 * 반자동 발주·송장 — 화면과 서버가 함께 쓰는 모양과 계산 (호출·저장은 server/autoOrder).
 * 어드민플러스는 공식 API 말고는 자동 접근을 금지하므로, 그쪽 작업(엑셀 올리기·결제·송장 엑셀 받기)만 사람이 한다.
 * 쿠팡 주문 모으기·발주 엑셀 만들기·쿠팡 송장 입력은 자동.
 */
import { COUPANG_COURIER_CODES, type WingOrderSheet } from "./coupangWing.ts";

export interface AutoSettings {
  /** 예약으로 쿠팡 주문 모으기 (상품준비중 처리) */
  orderOn: boolean;
  /** ["08:00", "14:00"] 한국 시각 */
  orderTimes: string[];
}

export const DEFAULT_SETTINGS: AutoSettings = { orderOn: false, orderTimes: ["08:00"] };

/** new: 엑셀 받기 전 · sent: 엑셀 받음(어드민 발주·운송장 대기) · invoiced: 쿠팡 송장 입력 끝 · check: 확인 필요 */
export type JobState = "new" | "sent" | "invoiced" | "check";

export interface JobItem {
  vendorItemId: string;
  name: string;
  qty: number;
}

/** 쿠팡 묶음배송 하나 = 어드민플러스 주문 하나(거래처 주문번호 = 묶음배송번호). 받는 분 정보는 담지 않는다 */
export interface Job {
  box: string;
  orderId: string;
  items: JobItem[];
  state: JobState;
  sentAt?: string;
  courier?: string;
  invoice?: string;
  message?: string;
  at: string;
  updated: string;
}

export const STATE_TEXT: Record<JobState, string> = {
  new: "새 주문 · 엑셀 받기 전",
  sent: "엑셀 받음 · 운송장 대기",
  invoiced: "쿠팡 송장 입력 완료",
  check: "확인 필요",
};

/** 거래처 택배사 이름 → 쿠팡 택배사 코드 (모르면 "") */
export function courierCode(name: string): string {
  const n = name.replace(/\s/g, "");
  if (!n) return "";
  if (COUPANG_COURIER_CODES[n]) return COUPANG_COURIER_CODES[n];
  const rules: [RegExp, string][] = [
    [/CJ|대한통운/i, "CJGLS"],
    [/롯데|현대/, "HYUNDAI"],
    [/한진/, "HANJIN"],
    [/우체국|우편/, "EPOST"],
    [/로젠/, "KGB"],
    [/경동/, "KDEXP"],
    [/대신/, "DAESIN"],
    [/일양/, "ILYANG"],
    [/합동/, "HDEXP"],
    [/천일/, "CHUNIL"],
  ];
  return rules.find(([re]) => re.test(n))?.[1] ?? "";
}

const liveQty = (it: NonNullable<WingOrderSheet["orderItems"]>[number]) => Math.max(0, (it.shippingCount ?? 0) - (it.cancelCount ?? 0) - (it.holdCountForCancel ?? 0));

/** 쿠팡 발주서 → 작업(받는 분 정보 없이). 같은 묶음배송은 하나로 */
export function jobsFromSheets(sheets: WingOrderSheet[], now: string): Job[] {
  const out = new Map<string, Job>();
  for (const s of sheets) {
    const box = String(s.shipmentBoxId ?? s.orderId);
    if (out.has(box)) continue;
    const items = (s.orderItems ?? [])
      .map((it) => ({ vendorItemId: String(it.vendorItemId ?? ""), name: [it.sellerProductName || it.vendorItemName, it.sellerProductItemName].filter(Boolean).join(" / "), qty: liveQty(it) }))
      .filter((it) => it.qty > 0);
    if (items.length) out.set(box, { box, orderId: String(s.orderId), items, state: "new", at: now, updated: now });
  }
  return [...out.values()];
}

/** 어드민플러스 엑셀 주문 입력이 머리글로 자동 인식하는 이름 그대로 */
export const ADMINPLUS_HEADERS = ["거래처 주문번호", "주문상품", "주문옵션", "주문수량", "주문자", "수령인", "수령인 연락처1", "수령인 연락처2", "수령인 우편번호", "수령인 주소1", "수령인 주소2", "배송 메세지"];

/** 어드민플러스 발주 엑셀 행 (상품 한 줄 = 한 행, 묶음배송번호가 같으면 한 주문) */
export function adminplusRows(sheets: WingOrderSheet[], boxes: Set<string>): string[][] {
  const rows: string[][] = [ADMINPLUS_HEADERS];
  const done = new Set<string>();
  for (const s of sheets) {
    const box = String(s.shipmentBoxId ?? s.orderId);
    if (!boxes.has(box) || done.has(box)) continue;
    done.add(box);
    const r = s.receiver ?? {};
    for (const it of s.orderItems ?? []) {
      const qty = liveQty(it);
      if (!qty) continue;
      rows.push([
        box,
        it.sellerProductName || it.vendorItemName || "",
        it.sellerProductItemName || "",
        String(qty),
        s.orderer?.name ?? r.name ?? "",
        r.name ?? "",
        r.safeNumber || r.receiverNumber || "",
        r.receiverNumber && r.receiverNumber !== r.safeNumber ? r.receiverNumber : "",
        r.postCode ?? "",
        r.addr1 ?? "",
        r.addr2 ?? "",
        s.parcelPrintMessage ?? "",
      ]);
    }
  }
  return rows;
}

export type TrackingRow = { box: string; courier: string; invoice: string };

/**
 * 어드민플러스에서 받은 송장(배송) 엑셀 → 묶음배송번호별 운송장.
 * 머리글 줄을 앞 10줄에서 찾고, 거래처 주문번호·택배사·운송장번호 열을 이름으로 고른다.
 */
export function parseTrackingSheet(rows: string[][]): { rows: TrackingRow[]; error?: string } {
  const norm = (s: string) => String(s ?? "").replace(/\s/g, "");
  const headerAt = rows.slice(0, 10).findIndex((r) => r.some((c) => /운송장|송장번호/.test(norm(c))));
  if (headerAt < 0) return { rows: [], error: "운송장번호 열을 찾지 못했어요. 어드민플러스에서 송장(배송) 엑셀을 받아 올려 주세요." };
  const h = rows[headerAt].map(norm);
  const col = (re: RegExp) => h.findIndex((c) => re.test(c));
  const boxCol = [/거래처주문번호/, /고객주문번호|판매처주문번호|쇼핑몰주문번호/, /주문번호/].map(col).find((i) => i >= 0) ?? -1;
  const invCol = col(/운송장|송장번호/);
  const courCol = col(/택배사|배송사|택배/);
  if (boxCol < 0) return { rows: [], error: "거래처 주문번호 열이 없어요. 어드민플러스 엑셀 받기에서 '거래처 주문번호' 항목을 넣어 받아 주세요." };
  const out: TrackingRow[] = [];
  const seen = new Set<string>();
  for (const r of rows.slice(headerAt + 1)) {
    const box = norm(r[boxCol]).replace(/\.0$/, "");
    const invoice = norm(r[invCol]).replace(/[^0-9A-Za-z]/g, "");
    if (!box || !invoice || seen.has(box)) continue;
    seen.add(box);
    out.push({ box, invoice, courier: courCol >= 0 ? String(r[courCol] ?? "").trim() : "" });
  }
  return { rows: out };
}

/** 한국 시각 { date: "2026-12-21", time: "08:05" } */
export function kstNow(d = new Date()) {
  const k = new Date(d.getTime() + 9 * 3600_000).toISOString();
  return { date: k.slice(0, 10), time: k.slice(11, 16) };
}

/**
 * 오늘 아직 안 돈 예약 중 시각이 지난 것들. PC가 꺼져 있다 켜지면 지난 예약을 그때 한 번 돌린다.
 * lastRun: 예약 이름 → 마지막으로 돈 날짜
 */
export function dueSlots(settings: AutoSettings, lastRun: Record<string, string>, now = kstNow()) {
  if (!settings.orderOn) return [];
  return settings.orderTimes.filter((t) => /^\d\d:\d\d$/.test(t) && now.time >= t && lastRun[`order@${t}`] !== now.date).map((t) => `order@${t}`);
}
