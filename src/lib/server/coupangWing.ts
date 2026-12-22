/**
 * 쿠팡 윙 Open API 호출 (HMAC 서명). 키 발급: 윙 → 판매자정보 → 추가판매자정보 → OPEN API 키 발급.
 * 환경변수 COUPANG_VENDOR_ID(업체코드)·COUPANG_ACCESS_KEY·COUPANG_SECRET_KEY. 키는 180일마다 재발급.
 * 매출 합계(getWingSales)는 개인정보 없이 합계만 돌려준다.
 * 발주 자동화(getWingOrderRows)는 발주서를 만들려고 받는 분·주소를 브라우저에 넘기되 서버에 남기지 않는다(캐시 없음).
 */
import { env, memberKey } from "@/server/member/context";
import { createHmac } from "node:crypto";
import { NEW_ORDER_STATUSES, ORDER_STATUSES, dateChunks, orderSheetsToTable, summarizeOrderSheets, type WingInvoiceBox, type WingInvoiceItem, type WingOrderSheet, type WingSales } from "../coupangWing.ts";

const HOST = "https://api-gateway.coupang.com";
const KEYS = ["COUPANG_VENDOR_ID", "COUPANG_ACCESS_KEY", "COUPANG_SECRET_KEY"] as const;
const PAGE_SIZE = 50;
/** 한 상태·기간에서 이보다 많이 넘기면 비정상으로 보고 멈춘다 (50 × 60 = 3,000건) */
const MAX_PAGES = 60;
const CACHE_MS = 10 * 60 * 1000;

const cache = new Map<string, { at: number; body: WingSales }>();

export const wingConfigured = () => KEYS.every((k) => Boolean(env(k)?.trim()));

/** UTC yyMMdd'T'HHmmss'Z' */
export const signedDate = (now: Date) => `${now.toISOString().slice(2, 19).replace(/[-:]/g, "")}Z`;

export function authorization(method: string, path: string, query: string, accessKey: string, secretKey: string, now = new Date()) {
  const datetime = signedDate(now);
  const signature = createHmac("sha256", secretKey).update(datetime + method + path + query).digest("hex");
  return `CEA algorithm=HmacSHA256, access-key=${accessKey}, signed-date=${datetime}, signature=${signature}`;
}

export class WingError extends Error {}

/** 배송번호·주문번호·옵션ID는 2^53을 넘을 수 있어 JSON 숫자 그대로 읽으면 끝자리가 바뀐다 → 문자열로 읽는다 */
const ID_FIELDS = /("(?:shipmentBoxId|orderId|vendorItemId)"\s*:\s*)(-?\d+)/g;
export const parseIds = (text: string): unknown => {
  try {
    return JSON.parse(text.replace(ID_FIELDS, '$1"$2"'));
  } catch {
    return {};
  }
};
/** 보낼 때는 쿠팡이 정수로 받으므로 따옴표를 벗긴다 */
export const stringifyIds = (body: unknown) => JSON.stringify(body).replace(/("(?:shipmentBoxId|orderId|vendorItemId)":)"(\d+)"/g, "$1$2").replace(/("shipmentBoxIds":\[)([^\]]*)\]/g, (_, head: string, list: string) => `${head}${list.replace(/"(\d+)"/g, "$1")}]`);

const friendly = (status: number, message: string) => {
  if (status === 401) return "쿠팡 API 인증에 실패했어요. ACCESS_KEY·SECRET_KEY가 맞는지, 180일 유효기간이 지나지 않았는지 확인해 주세요.";
  if (status === 403) return "쿠팡이 이 컴퓨터의 접속을 막았어요. 윙에서 API 키를 발급할 때 등록한 IP가 지금 이 PC(서버)의 공인 IP와 같은지 확인해 주세요.";
  if (status === 429) return "쿠팡 API 호출이 너무 많아요. 잠시 뒤 다시 시도해 주세요.";
  return `쿠팡 API 오류(${status})${message ? `: ${message}` : ""}`;
};

async function getOrderSheets(from: string, to: string, status: string, nextToken: string) {
  const vendorId = env("COUPANG_VENDOR_ID")!.trim();
  const path = `/v2/providers/openapi/apis/api/v5/vendors/${encodeURIComponent(vendorId)}/ordersheets`;
  const query = `createdAtFrom=${from}%2B09:00&createdAtTo=${to}%2B09:00&status=${status}&maxPerPage=${PAGE_SIZE}${nextToken ? `&nextToken=${encodeURIComponent(nextToken)}` : ""}`;
  const res = await fetch(`${HOST}${path}?${query}`, {
    headers: {
      Authorization: authorization("GET", path, query, env("COUPANG_ACCESS_KEY")!.trim(), env("COUPANG_SECRET_KEY")!.trim()),
      "Content-Type": "application/json;charset=UTF-8",
    },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const json = parseIds(await res.text()) as { message?: string; data?: WingOrderSheet[]; nextToken?: string };
  if (!res.ok) throw new WingError(friendly(res.status, json.message ?? ""));
  return { data: json.data ?? [], nextToken: json.nextToken ?? "" };
}

async function collectSheets(from: string, to: string, statuses: readonly string[]) {
  const sheets: WingOrderSheet[] = [];
  for (const [start, end] of dateChunks(from, to)) {
    for (const status of statuses) {
      let token = "";
      for (let page = 0; page < MAX_PAGES; page++) {
        const { data, nextToken } = await getOrderSheets(start, end, status, token);
        sheets.push(...data);
        if (!nextToken) break;
        token = nextToken;
      }
    }
  }
  return sheets;
}

/** 자동 발주용: 기간·상태의 발주서 원본 (받는 분 정보 포함 — 저장하지 말 것) */
export const getWingSheets = (from: string, to: string, statuses: readonly string[]) => collectSheets(from, to, statuses);

/** 결제완료 → 상품준비중. 성공한 배송번호 목록을 돌려준다 */
export async function acknowledgeWing(boxIds: string[]) {
  const vendorId = env("COUPANG_VENDOR_ID")!.trim();
  const path = `/v2/providers/openapi/apis/api/v4/vendors/${encodeURIComponent(vendorId)}/ordersheets/acknowledgement`;
  const ok: string[] = [];
  for (const ids of chunk(boxIds, 50)) {
    for (const r of await sendWing("PATCH", path, { vendorId, shipmentBoxIds: ids })) if (r.succeed) ok.push(String(r.shipmentBoxId));
  }
  return ok;
}

/** 기간 안에 들어온, 아직 발송하지 않은 주문(결제완료·상품준비중)을 주문 표로 */
export async function getWingOrderRows(from: string, to: string) {
  return orderSheetsToTable(await collectSheets(from, to, NEW_ORDER_STATUSES));
}

/** 기간(한국 날짜, 양 끝 포함)의 살아 있는 주문을 상태별·30일 단위로 모두 받아 합계를 낸다 */
export async function getWingSales(from: string, to: string): Promise<WingSales> {
  const key = memberKey(`${from}~${to}`);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.body;

  const body = summarizeOrderSheets(await collectSheets(from, to, ORDER_STATUSES), from, to);
  cache.set(key, { at: Date.now(), body });
  return body;
}

type WingResult = { shipmentBoxId: string; succeed: boolean; resultCode?: string; resultMessage?: string | null };

async function sendWing(method: "PATCH" | "POST", path: string, body: unknown) {
  const res = await fetch(`${HOST}${path}`, {
    method,
    headers: {
      Authorization: authorization(method, path, "", env("COUPANG_ACCESS_KEY")!.trim(), env("COUPANG_SECRET_KEY")!.trim()),
      "Content-Type": "application/json;charset=UTF-8",
    },
    body: stringifyIds(body),
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  const json = parseIds(await res.text()) as { message?: string; data?: { responseList?: WingResult[]; responseMessage?: string } };
  if (!res.ok) throw new WingError(friendly(res.status, json.message ?? ""));
  return json.data?.responseList ?? [];
}

const chunk = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** 쿠팡 결과 코드 → 판매자가 알아볼 말 */
const RESULT_TEXT: Record<string, string> = {
  INVALID_STATUS: "주문 상태가 바뀌었어요(이미 발송·취소됐는지 쿠팡 윙에서 확인)",
  DUPLICATE_INVOICE_NUMBER: "이미 다른 주문에 쓴 송장번호예요",
  INVALID_INVOICE_NUMBER: "택배사 송장번호 형식이 아니에요",
  NOT_ALLOW_INVOICE_NUMBER_RE_UPLOAD: "이미 송장이 등록돼 있어요",
  ORDER_DELIVERY_CANCELED: "취소된 주문(또는 출고중지 요청)이에요",
  ORDER_DELIVERY_PARTIAL_STOP_REQUESTED: "출고중지 요청이 들어온 주문이에요",
  ORDER_DELIVERY_CANCELED_HOLDING_FOR_CANCEL: "취소 대기 중인 주문이에요",
  NOT_FOUND_VENDOR_ITEM: "같은 상자의 다른 상품이 빠졌어요",
  NOT_FOUND_SHIPMENT_BOX: "쿠팡에 없는 배송번호예요",
};
const resultText = (r: WingResult) => RESULT_TEXT[r.resultCode ?? ""] ?? r.resultMessage ?? r.resultCode ?? "실패";

/**
 * 송장 등록. 결제완료(ACCEPT) 상자는 먼저 상품준비중으로 바꾼 뒤(쿠팡은 상품준비중에만 송장을 받음) 송장을 올린다.
 * 둘 다 한 번에 50개씩. 상자마다 성공·실패를 돌려준다.
 */
export async function uploadWingInvoices(items: WingInvoiceItem[]): Promise<WingInvoiceBox[]> {
  const vendorId = env("COUPANG_VENDOR_ID")!.trim();
  const base = `/v2/providers/openapi/apis/api/v4/vendors/${encodeURIComponent(vendorId)}`;
  const failed = new Map<string, string>();

  const toAck = [...new Set(items.filter((i) => i.accept).map((i) => i.shipmentBoxId))];
  for (const ids of chunk(toAck, 50)) {
    for (const r of await sendWing("PATCH", `${base}/ordersheets/acknowledgement`, { vendorId, shipmentBoxIds: ids })) {
      if (!r.succeed) failed.set(String(r.shipmentBoxId), `상품준비중 처리 실패: ${resultText(r)}`);
    }
  }

  const ready = items.filter((i) => !failed.has(i.shipmentBoxId));
  const done = new Map<string, string>();
  for (const list of chunk(ready, 50)) {
    const dtos = list.map((i) => ({
      shipmentBoxId: i.shipmentBoxId,
      orderId: i.orderId,
      vendorItemId: i.vendorItemId,
      deliveryCompanyCode: i.deliveryCompanyCode,
      invoiceNumber: i.invoiceNumber,
      splitShipping: false,
      preSplitShipped: false,
      estimatedShippingDate: "",
    }));
    for (const r of await sendWing("POST", `${base}/orders/invoices`, { vendorId, orderSheetInvoiceApplyDtos: dtos })) {
      if (r.succeed) done.set(String(r.shipmentBoxId), "");
      else failed.set(String(r.shipmentBoxId), resultText(r));
    }
  }

  return [...new Set(items.map((i) => i.shipmentBoxId))].map((box) => {
    const ok = done.has(box) && !failed.has(box);
    return { shipmentBoxId: box, label: "", ok, message: ok ? "등록됨" : (failed.get(box) ?? "쿠팡이 결과를 돌려주지 않았어요 — 쿠팡 윙에서 확인") };
  });
}
