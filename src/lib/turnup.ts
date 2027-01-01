/**
 * 턴업팜 파트너 포털(wingsfarm-b2b) 발주 — 화면과 서버가 함께 쓰는 모양과 계산 (호출은 server/b2b/run.ts).
 * 쿠팡 상품 ↔ 턴업 옵션 연결은 포털의 "상품명 별칭"(alias → optionId)에 저장해, 포털 엑셀 발주에서도 같이 쓰인다.
 */
import { itemName, liveQty } from "./autoOrder.ts";
import type { WingOrderSheet } from "./coupangWing.ts";

/** 턴업팜(윙스팜 B2B) 파트너 포털 주소 */
export const TURNUP_URL = (process.env.TURNUP_URL || "https://wingsfarm-b2b.vercel.app").replace(/\/$/, "");

/** 포털 /api/state 의 상품 옵션 (필요한 것만) */
/** 포털 옵션 번호는 숫자로 온다 — 비교는 늘 String()으로 */
export type TurnupOption = { id: number | string; productName: string; name: string; price: number; soldOut?: boolean };
export type TurnupMapping = { alias: string; optionId: number | string };
export type TurnupOrder = {
  id: string;
  status: string;
  externalId?: string;
  channel?: string;
  source?: string;
  carrier?: string;
  trackingNo?: string;
  createdAt?: string;
  items: { productName?: string; optionName?: string; qty: number; price?: number }[];
  shipping?: number;
};

/** 포털이 별칭을 찾을 때 쓰는 정규화와 똑같이 (포털 bundle의 Bn) */
export const aliasOf = (s: string) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[\s[\]()★⭐*\-_./]/g, "")
    .replace(/키로|킬로/g, "kg");

/** 쿠팡 상품 이름 → 연결된 턴업 옵션 (품절이면 없음) */
export function optionFor(name: string, options: TurnupOption[], mappings: TurnupMapping[]) {
  const a = aliasOf(name);
  const id = mappings.find((m) => m.alias === a)?.optionId;
  return id === undefined ? undefined : options.find((o) => String(o.id) === String(id) && !o.soldOut);
}

export const orderTotal = (o: TurnupOrder) => o.items.reduce((n, it) => n + (it.price ?? 0) * it.qty, 0) + (o.shipping ?? 0);

/** 포털 POST /api/orders 의 주문 한 건 (requestId는 서버가 붙인다) */
export type TurnupOrderInput = {
  customerName: string;
  phone: string;
  zipcode: string;
  address: string;
  addressDetail: string;
  requestDate: string;
  memo: string;
  paymentMethod: "예치금";
  channel: "쿠팡";
  externalId: string;
  source: "윙스팜AI";
  saveAddress: false;
  items: { optionId: number | string; qty: number; externalName: string }[];
};

/** 포털 형식 010-0000-0000. 실제 휴대폰 번호가 있으면 그것을, 없으면 안심번호(0504…)를 */
export function phoneOf(...nums: (string | undefined)[]) {
  const digits = nums.map((n) => String(n ?? "").replace(/\D/g, "")).filter(Boolean);
  const d = digits.find((n) => /^01[016789]\d{7,8}$/.test(n)) ?? digits[0] ?? "";
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d.length >= 11 ? `${d.slice(0, d.length - 8)}-${d.slice(-8, -4)}-${d.slice(-4)}` : d;
}

/**
 * 쿠팡 발주서 → 턴업 주문 (묶음배송 하나 = 주문 하나, 외부주문번호 = 묶음배송번호).
 * optionId: 턴업 옵션 번호 · null = 직접 소싱(턴업팜 발주 안 함) · undefined = 아직 안 고름.
 * 안 고른 상품이 있으면 missing, 전부 직접 소싱이면 self, 둘이 섞였으면 mixed (송장이 묶음 하나라 자동 발주하지 않음).
 * 받는 분 정보가 들었으니 저장하지 말 것.
 */
export function turnupOrders(sheets: WingOrderSheet[], boxes: Set<string>, optionId: (name: string) => number | string | null | undefined, today: string) {
  const orders: TurnupOrderInput[] = [];
  const missing: string[] = [];
  const self: string[] = [];
  const mixed: string[] = [];
  const done = new Set<string>();
  for (const s of sheets) {
    const box = String(s.shipmentBoxId ?? s.orderId);
    if (!boxes.has(box) || done.has(box)) continue;
    done.add(box);
    const lines = (s.orderItems ?? []).filter((it) => liveQty(it) > 0).map((it) => ({ name: itemName(it), qty: liveQty(it), id: optionId(itemName(it)) }));
    if (!lines.length) continue;
    if (lines.some((l) => l.id === undefined)) {
      missing.push(box);
      continue;
    }
    if (lines.some((l) => l.id === null)) {
      (lines.every((l) => l.id === null) ? self : mixed).push(box);
      continue;
    }
    const r = s.receiver ?? {};
    orders.push({
      customerName: r.name ?? "",
      phone: phoneOf(r.receiverNumber, r.safeNumber),
      zipcode: r.postCode ?? "",
      address: r.addr1 ?? "",
      addressDetail: r.addr2 ?? "",
      requestDate: today,
      memo: s.parcelPrintMessage ?? "",
      paymentMethod: "예치금",
      channel: "쿠팡",
      externalId: box,
      source: "윙스팜AI",
      saveAddress: false,
      items: lines.map((l) => ({ optionId: l.id!, qty: l.qty, externalName: l.name })),
    });
  }
  return { orders, missing, self, mixed };
}
