/**
 * 자동 발주·송장 — 화면과 서버가 함께 쓰는 모양과 계산 (호출·저장은 server/autoOrder).
 */
import { COUPANG_COURIER_CODES, type WingOrderSheet } from "./coupangWing.ts";

export type PayMode = "confirm" | "auto";

export interface AutoSettings {
  /** 예약 발주 켜기 */
  orderOn: boolean;
  /** "08:00" (한국 시각) */
  orderTime: string;
  invoiceOn: boolean;
  invoiceTimes: string[];
  payMode: PayMode;
  /** 자동 결제일 때 하루 최대 결제 금액(원). 넘으면 멈추고 확인을 기다린다 */
  dailyCap: number;
}

export const DEFAULT_SETTINGS: AutoSettings = { orderOn: false, orderTime: "08:00", invoiceOn: false, invoiceTimes: ["18:00", "21:00"], payMode: "confirm", dailyCap: 300000 };

/** 쿠팡 옵션ID → 거래처 상품 (쿠팡 1개 = 거래처 qty개) */
export interface Match {
  label: string;
  code: string;
  optionCode: string;
  name: string;
  option: string;
  qty: number;
}

export type JobState = "unmatched" | "failed" | "ordered" | "paid" | "invoiced" | "check";

export interface JobItem {
  vendorItemId: string;
  name: string;
  qty: number;
}

/** 쿠팡 묶음배송 하나 = 거래처 주문 하나. 받는 분 정보는 담지 않는다 */
export interface Job {
  box: string;
  orderId: string;
  items: JobItem[];
  state: JobState;
  orderKey?: string;
  supplierOrderCode?: string;
  amount?: number;
  paidAt?: string;
  courier?: string;
  invoice?: string;
  message?: string;
  at: string;
  updated: string;
}

export const STATE_TEXT: Record<JobState, string> = {
  unmatched: "상품 연결 필요",
  failed: "발주 실패",
  ordered: "발주됨 · 결제 대기",
  paid: "결제 완료 · 송장 대기",
  invoiced: "송장 입력 완료",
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

/** 받는 분 정보를 포함한 발주 묶음 (서버 메모리에서만 쓰고 저장하지 않는다) */
export interface Draft {
  job: Job;
  order?: {
    code: string;
    receiver: { name: string; phone: string; zip: string; addr1: string; addr2: string };
    message: string;
    items: { code: string; optionCode: string; qty: number }[];
  };
}

/**
 * 쿠팡 결제완료 발주서 → 거래처 발주 묶음.
 * 이미 발주된(ordered 이상) 배송번호는 건너뛴다. 연결 안 된 옵션이 하나라도 있으면 unmatched로 남긴다.
 */
export function buildDrafts(sheets: WingOrderSheet[], matches: Record<string, Match>, jobs: Record<string, Job>, now: string, links: Record<string, Match> = {}): Draft[] {
  const seen = new Set<string>();
  const out: Draft[] = [];
  for (const s of sheets) {
    const box = String(s.shipmentBoxId ?? s.orderId);
    if (seen.has(box)) continue;
    seen.add(box);
    const prev = jobs[box];
    if (prev && !["unmatched", "failed"].includes(prev.state)) continue;

    const items = (s.orderItems ?? [])
      .map((it) => ({ vendorItemId: String(it.vendorItemId ?? ""), sellerProductId: String(it.sellerProductId ?? ""), name: [it.sellerProductName || it.vendorItemName, it.sellerProductItemName].filter(Boolean).join(" / "), qty: liveQty(it) }))
      .filter((it) => it.qty > 0);
    // 옵션ID로 직접 연결한 게 먼저, 없으면 윙스팜에서 등록할 때 고른 거래처 상품(등록상품ID)
    const matchOf = (it: (typeof items)[number]) => matches[it.vendorItemId] ?? links[it.sellerProductId];
    if (!items.length) continue;

    const job: Job = { box, orderId: String(s.orderId), items: items.map(({ vendorItemId, name, qty }) => ({ vendorItemId, name, qty })), state: "unmatched", at: prev?.at ?? now, updated: now };
    const missing = items.filter((it) => !matchOf(it));
    if (missing.length) {
      job.message = `연결 안 된 상품: ${missing.map((m) => m.name).join(", ")}`;
      out.push({ job });
      continue;
    }
    const r = s.receiver ?? {};
    out.push({
      job,
      order: {
        code: box,
        receiver: { name: r.name ?? "", phone: r.safeNumber || r.receiverNumber || "", zip: r.postCode ?? "", addr1: r.addr1 ?? "", addr2: r.addr2 ?? "" },
        message: s.parcelPrintMessage ?? "",
        items: items.map((it) => {
          const m = matchOf(it)!;
          return { code: m.code, optionCode: m.optionCode, qty: it.qty * Math.max(1, m.qty) };
        }),
      },
    });
  }
  return out;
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
  const due: { kind: "order" | "invoice"; slot: string }[] = [];
  const check = (kind: "order" | "invoice", time: string) => {
    const slot = `${kind}@${time}`;
    if (/^\d\d:\d\d$/.test(time) && now.time >= time && lastRun[slot] !== now.date) due.push({ kind, slot });
  };
  if (settings.orderOn) check("order", settings.orderTime);
  if (settings.invoiceOn) for (const t of settings.invoiceTimes) check("invoice", t);
  return due;
}
