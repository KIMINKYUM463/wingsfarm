/**
 * 반자동 발주·송장 — 화면과 서버가 함께 쓰는 모양과 계산 (호출·저장은 server/autoOrder).
 * 어드민플러스는 공식 API 말고는 자동 접근을 금지하므로, 그쪽 작업(엑셀 올리기·결제·송장 엑셀 받기)만 사람이 한다.
 * 쿠팡 주문 모으기(상품준비중)·발주 엑셀 만들기·쿠팡 송장 입력은 자동.
 */
import { COUPANG_COURIER_CODES, type WingOrderSheet } from "./coupangWing.ts";

export interface AutoSettings {
  /** 예약으로 쿠팡 주문 모으기 (상품준비중 처리) */
  orderOn: boolean;
  /** ["08:00", "14:00"] 한국 시각 */
  orderTimes: string[];
  /** 모은 주문을 턴업팜에 자동 발주 (턴업 상품이 모두 연결된 주문만) */
  turnupOn?: boolean;
  /** 턴업팜에 발주하지 않는 직접 소싱 상품 (aliasOf 이름) */
  turnupSelf?: string[];
}

export const DEFAULT_SETTINGS: AutoSettings = { orderOn: false, orderTimes: ["08:00"] };

/** new: 운송장 대기 · invoiced: 쿠팡 송장 입력 끝 · check: 확인 필요 */
export type JobState = "new" | "invoiced" | "check";

export interface JobItem {
  vendorItemId: string;
  name: string;
  qty: number;
}

/** 쿠팡 묶음배송 하나. 받는 분 정보는 담지 않는다 */
export interface Job {
  box: string;
  orderId: string;
  items: JobItem[];
  state: JobState;
  courier?: string;
  invoice?: string;
  message?: string;
  /** 목록에서 숨김. 기록까지 지우면 송장 엑셀을 올릴 때 쿠팡에서 다시 불러와 나타난다 */
  hidden?: boolean;
  /** 발주 엑셀로 받은 때. 같은 주문을 두 번 발주하지 않게 다음 엑셀에서 뺀다 */
  sentAt?: string;
  /** 턴업에 발주한 주문 번호 — 운영자가 모아 어드민플러스에 넣고 송장도 넣어 준다 */
  b2b?: string;
  at: string;
  updated: string;
}

export const STATE_TEXT: Record<JobState, string> = {
  new: "상품준비중 · 운송장 대기",
  invoiced: "쿠팡 송장 입력 완료",
  check: "확인 필요",
};

export const stateText = (j: Job) => (j.state === "new" ? (j.b2b ? "턴업에 발주함 · 운송장 대기" : j.sentAt ? "엑셀 받음 · 운송장 대기" : "상품준비중 · 발주 전") : STATE_TEXT[j.state]);

/** 아직 발주 엑셀로 받지 않은 주문 */
export const needsSheet = (j: Job) => j.state === "new" && !j.sentAt && !j.b2b && !j.hidden;

/** 화면에 보일 주문 — 숨겼어도 송장 입력에 문제가 생기면 다시 보인다 */
export const isShown = (j: Job) => !j.hidden || j.state === "check";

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

export const liveQty = (it: NonNullable<WingOrderSheet["orderItems"]>[number]) => Math.max(0, (it.shippingCount ?? 0) - (it.cancelCount ?? 0) - (it.holdCountForCancel ?? 0));

/** 쿠팡 발주서 → 작업(받는 분 정보 없이). 같은 묶음배송은 하나로 */
/** 쿠팡 상품 이름 "상품명 / 옵션명" — 진행 상황과 턴업 상품 연결이 같은 이름을 쓴다 */
export const itemName = (it: NonNullable<WingOrderSheet["orderItems"]>[number]) => [it.sellerProductName || it.vendorItemName, it.sellerProductItemName].filter(Boolean).join(" / ");

export function jobsFromSheets(sheets: WingOrderSheet[], now: string): Job[] {
  const out = new Map<string, Job>();
  for (const s of sheets) {
    const box = String(s.shipmentBoxId ?? s.orderId);
    if (out.has(box)) continue;
    const items = (s.orderItems ?? [])
      .map((it) => ({ vendorItemId: String(it.vendorItemId ?? ""), name: itemName(it), qty: liveQty(it) }))
      .filter((it) => it.qty > 0);
    if (items.length) out.set(box, { box, orderId: String(s.orderId), items, state: "new", at: now, updated: now });
  }
  return [...out.values()];
}

/** 어드민플러스 엑셀 주문 입력의 머리글 이름 그대로 */
export const ADMINPLUS_HEADERS = ["거래처 주문번호", "주문상품", "주문옵션", "주문수량", "주문자", "수령인", "수령인 연락처1", "수령인 연락처2", "수령인 우편번호", "수령인 주소1", "수령인 주소2", "배송 메세지"];

/**
 * 발주 엑셀 행 (상품 한 줄 = 한 행, 묶음배송번호가 같으면 한 주문). 받는 분 정보가 들었으니 저장하지 말 것.
 * names: 쿠팡 옵션 id → [거래처 상품명, 옵션명] (턴업 발주처럼 거래처 상품으로 바꿔 넣을 때)
 */
export function adminplusRows(sheets: WingOrderSheet[], boxes: Set<string>, names: Record<string, [string, string]> = {}): string[][] {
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
      const named = names[String(it.vendorItemId ?? "")];
      rows.push([
        box,
        named?.[0] ?? (it.sellerProductName || it.vendorItemName || ""),
        named?.[1] ?? (it.sellerProductItemName || ""),
        String(qty),
        s.orderer?.name ?? r.name ?? "",
        r.name ?? "",
        r.safeNumber || r.receiverNumber || "",
        r.safeNumber && r.receiverNumber && r.receiverNumber !== r.safeNumber ? r.receiverNumber : "",
        r.postCode ?? "",
        r.addr1 ?? "",
        r.addr2 ?? "",
        s.parcelPrintMessage ?? "",
      ]);
    }
  }
  return rows;
}

/** box: 엑셀의 주문번호(묶음배송번호·쿠팡 주문번호 어느 쪽이든, 없으면 ""). name·phone: 주문번호로 못 찾을 때 받는 분으로 찾기 */
export type TrackingRow = { box: string; courier: string; invoice: string; name: string; phone: string; product: string };

const flat = (s: string) => s.replace(/\s/g, "").toLowerCase();

/** 송장 줄의 상품명이 이 묶음의 상품과 얼마나 맞나: 2 옵션까지, 1 상품명만, 0 모름 */
function productScore(product: string, job: Job) {
  const text = flat(product);
  if (!text) return 0;
  let best = 0;
  for (const it of job.items) {
    const [name, ...opt] = it.name.split(" / ");
    // 쿠팡 옵션 앞의 "1개 "·"2박스 " 같은 수량은 거래처 상품명에 없을 수 있어 뗀다
    const o = flat(opt.join("").replace(/^\d+\s*(개|박스|팩|봉|세트|통)\s*/, ""));
    if (o && text.includes(o)) return 2;
    if (name && (text.includes(flat(name)) || flat(name).includes(text))) best = 1;
  }
  return best;
}

/**
 * 송장 한 줄을 넣을 묶음배송 고르기 — 한 주문이 여러 상자로 나뉜 경우를 위해.
 * 아직 진행 중 → 이번에 송장 안 받은 상자 → 상품명이 맞는 상자 순. 모두 이미 받았으면 undefined(같은 상자의 다른 줄).
 */
export function pickJob(row: TrackingRow, candidates: Job[], open: Set<string>, taken: Set<string>): Job | undefined {
  const uniq = [...new Map(candidates.map((j) => [j.box, j])).values()];
  if (!uniq.length) return undefined;
  const live = uniq.filter((j) => open.has(j.box));
  if (!live.length) return uniq[0];
  const free = live.filter((j) => !taken.has(j.box));
  if (!free.length) return undefined;
  return free.sort((a, b) => productScore(row.product, b) - productScore(row.product, a))[0];
}

export const phoneKey = (name: string, phone: string) => `${name.replace(/\s/g, "")}|${phone.replace(/\D/g, "")}`;

/**
 * 어드민플러스에서 받은 송장(배송) 엑셀 → 운송장 목록.
 * 머리글 줄을 앞 10줄에서 찾고, 주문번호·택배사·운송장번호·수령인·연락처 열을 이름으로 고른다.
 * 예전 '쿠팡 송장 등록' 프로그램처럼 주문번호로 못 맞추면 수령인+연락처로 맞춘다.
 */
export function parseTrackingSheet(rows: string[][]): { rows: TrackingRow[]; error?: string } {
  const norm = (s: string) => String(s ?? "").replace(/\s/g, "");
  const headerAt = rows.slice(0, 10).findIndex((r) => r.some((c) => /운송장|송장번호/.test(norm(c))));
  if (headerAt < 0) return { rows: [], error: "운송장번호 열을 찾지 못했어요. 어드민플러스에서 송장(배송) 엑셀을 받아 올려 주세요." };
  const h = rows[headerAt].map(norm);
  const col = (re: RegExp) => h.findIndex((c) => re.test(c));
  const first = (res: RegExp[]) => res.map(col).find((i) => i >= 0) ?? -1;
  const boxCol = first([/거래처주문번호/, /묶음배송번호/, /고객주문번호|판매처주문번호|쇼핑몰주문번호|마켓주문번호/, /^주문번호$/]);
  const invCol = col(/운송장|송장번호/);
  const courCol = col(/택배사|배송사|택배/);
  const nameCol = first([/^(수령인|받는분|받는사람|수취인이름|수취인|\(수\)성명)$/]);
  const phoneCol = first([/^(수령인연락처1?|받는분연락처|수취인전화번호|수취인연락처|\(수\)연락처)$/]);
  const prodCols = [first([/^(주문상품|상품명|제품명|등록상품명)$/]), first([/^(주문옵션|옵션|옵션명|등록옵션명)$/])].filter((i) => i >= 0);
  if (boxCol < 0 && nameCol < 0) return { rows: [], error: "주문번호나 받는 분(수령인) 열이 없어요. 어드민플러스에서 받은 송장 엑셀이 맞는지 확인해 주세요." };
  const out: TrackingRow[] = [];
  const seen = new Set<string>();
  const val = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");
  for (const r of rows.slice(headerAt + 1)) {
    const box = norm(val(r, boxCol)).replace(/\.0$/, "");
    const invoice = norm(val(r, invCol)).replace(/[^0-9A-Za-z]/g, "");
    const name = val(r, nameCol);
    // 같은 송장이 상품마다 여러 줄로 오면 한 번만. 같은 주문이라도 송장이 다르면 다른 상자일 수 있어 둘 다 남긴다
    const key = `${box || phoneKey(name, val(r, phoneCol))}|${invoice}`;
    if (!invoice || (!box && !name) || seen.has(key)) continue;
    seen.add(key);
    out.push({ box, invoice, courier: val(r, courCol), name, phone: val(r, phoneCol), product: prodCols.map((i) => val(r, i)).join(" ") });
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
