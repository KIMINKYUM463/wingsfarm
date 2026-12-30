import { env, isAdmin, membersOn, ownEnv } from "@/server/member/context";
import { createHmac } from "node:crypto";
import { toDateKey } from "@/lib/format";
import type { AdGroup } from "@/lib/searchAd";

/** 식품 분야 (쇼핑인사이트 카테고리 코드) */
export const FOOD_CATEGORY = "50000006";

export type NaverService = "datalab" | "searchad";

const SERVICE_LABEL: Record<NaverService, string> = {
  datalab: "데이터랩(쇼핑인사이트)",
  searchad: "검색광고",
};

export class NaverApiError extends Error {
  readonly service: NaverService;
  readonly status: number;
  readonly body: string;

  constructor(service: NaverService, status: number, body: string) {
    super(`네이버 ${SERVICE_LABEL[service]} API ${status}: ${body}`);
    this.service = service;
    this.status = status;
    this.body = body;
  }

  get userMessage() {
    if (this.service === "datalab" && /scope status/i.test(this.body)) {
      return `네이버 애플리케이션에 '${SERVICE_LABEL[this.service]}' API 권한이 없습니다. 네이버클라우드 NAVER API HUB > Application에 쇼핑 인사이트를 추가해 주세요 (예전 개발자센터 키면 내 애플리케이션 > API 설정).`;
    }
    if (this.status === 401 || this.status === 403) {
      return this.service === "searchad" ? "네이버 검색광고 API 키(액세스 라이선스·비밀키·고객 ID)를 확인해 주세요." : "네이버 Client ID/Secret이 올바르지 않거나, 애플리케이션에 쇼핑 인사이트 API가 빠져 있어요. (NAVER API HUB 키·예전 개발자센터 키 모두 돼요)";
    }
    if (this.status === 429) return `네이버 ${SERVICE_LABEL[this.service]} API 호출 한도를 넘었습니다. 잠시 후 다시 시도해 주세요.`;
    const detail = this.detail;
    return `네이버 ${SERVICE_LABEL[this.service]} API 오류(${this.status})${detail ? `: ${detail}` : ""}`;
  }

  /** 네이버가 준 오류 설명 (errorMessage 또는 검색광고의 title) */
  private get detail() {
    try {
      const json = JSON.parse(this.body) as { errorMessage?: string; title?: string; message?: string; detail?: string };
      return [json.errorMessage ?? json.title ?? json.message, json.detail].filter(Boolean).join(" — ");
    } catch {
      return this.body.slice(0, 120);
    }
  }
}

export const errorMessage = (err: unknown) => (err instanceof NaverApiError ? err.userMessage : "네트워크 오류로 네이버 데이터를 불러오지 못했습니다.");

export interface OpenApiCredentials {
  id: string;
  secret: string;
}

export interface SearchAdCredentials {
  apiKey: string;
  secretKey: string;
  customerId: string;
}

export function openApiCredentials(): OpenApiCredentials | null {
  const [id, secret] = [env("NAVER_CLIENT_ID"), env("NAVER_CLIENT_SECRET")];
  return id && secret ? { id, secret } : null;
}

export function searchAdCredentials(): SearchAdCredentials | null {
  const [apiKey, secretKey, customerId] = [env("NAVER_AD_API_KEY"), env("NAVER_AD_SECRET_KEY"), env("NAVER_AD_CUSTOMER_ID")];
  return apiKey && secretKey && customerId ? { apiKey, secretKey, customerId } : null;
}

/** 광고 계정을 만지는 일(광고그룹·소재 등록)은 공용 키로 못 한다: 자기 키만, 관리자는 회사 키 */
export function adAccountCredentials(): SearchAdCredentials | null {
  const get = (k: string) => (!membersOn() || isAdmin() ? env(k) : ownEnv(k)?.trim());
  const [apiKey, secretKey, customerId] = [get("NAVER_AD_API_KEY"), get("NAVER_AD_SECRET_KEY"), get("NAVER_AD_CUSTOMER_ID")];
  return apiKey && secretKey && customerId ? { apiKey, secretKey, customerId } : null;
}

async function request<T>(service: NaverService, url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, cache: "no-store" });
  if (!res.ok) throw new NaverApiError(service, res.status, await res.text());
  return res.json() as Promise<T>;
}

/**
 * 데이터랩 쇼핑인사이트. 2026-07부터 새 키는 NAVER API HUB(네이버클라우드)에서만 발급되고,
 * 예전 개발자센터 키는 2027-06-30까지 동작한다. 경로·본문은 같고 주소와 인증 헤더만 다르므로
 * API HUB로 먼저 부르고, 인증 실패(401)면 개발자센터 주소로 다시 부른다.
 */
const HUB = "https://naverapihub.apigw.ntruss.com/shopping/v1";
const OLD = "https://openapi.naver.com/v1/datalab/shopping";
/** 개발자센터 키로 확인된 Client ID (다음부터는 바로 그쪽으로) */
const oldKeys = new Set<string>();

async function datalabPost<T>({ id, secret }: OpenApiCredentials, path: string, body: unknown): Promise<T> {
  const call = (old: boolean) =>
    request<T>("datalab", `${old ? OLD : HUB}${path}`, {
      method: "POST",
      headers: { ...(old ? { "X-Naver-Client-Id": id, "X-Naver-Client-Secret": secret } : { "X-NCP-APIGW-API-KEY-ID": id, "X-NCP-APIGW-API-KEY": secret }), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  if (oldKeys.has(id)) return call(true);
  try {
    return await call(false);
  } catch (err) {
    if (!(err instanceof NaverApiError && err.status === 401)) throw err;
    const result = await call(true);
    oldKeys.add(id);
    return result;
  }
}

export interface DateRange {
  startDate: string;
  endDate: string;
}

/** 진행 중인 주는 클릭이 덜 쌓여 하락처럼 보이므로 지난주 일요일까지의 완결된 주만 조회 */
export function completedWeeksRange(today: Date, weeks: number): DateRange {
  const end = new Date(today);
  end.setDate(end.getDate() - (end.getDay() === 0 ? 7 : end.getDay()));
  const start = new Date(end);
  start.setDate(start.getDate() - weeks * 7 + 1);
  return { startDate: toDateKey(start), endDate: toDateKey(end) };
}

/** 이번 달은 아직 덜 쌓였으므로 지난달까지 완결된 months개월 (각 달 1일 목록 포함) */
export function completedMonthsRange(today: Date, months: number): DateRange & { monthStarts: string[] } {
  const end = new Date(today.getFullYear(), today.getMonth(), 0);
  const monthStarts = Array.from({ length: months }, (_, i) => toDateKey(new Date(end.getFullYear(), end.getMonth() - months + 1 + i, 1)));
  return { startDate: monthStarts[0], endDate: toDateKey(end), monthStarts };
}

export interface DatalabPoint {
  period: string;
  ratio: number;
}

/** 쇼핑인사이트: 키워드별 클릭 추이 (요청당 최대 5개, 값은 요청 안에서의 상대값) */
export async function datalabKeywords(creds: OpenApiCredentials, range: DateRange, timeUnit: "week" | "month", keywords: { name: string; query: string }[]) {
  const json = await datalabPost<{ results: { title: string; data: DatalabPoint[] }[] }>(creds, "/category/keywords", {
    ...range,
    timeUnit,
    category: FOOD_CATEGORY,
    keyword: keywords.map((k) => ({ name: k.name, param: [k.query] })),
  });
  return json.results.map((r) => ({ name: r.title, data: r.data }));
}

/** 쇼핑인사이트: 한 키워드의 성별·연령·기기별 클릭 추이 */
export async function datalabBreakdown(creds: OpenApiCredentials, range: DateRange, kind: "age" | "gender" | "device", keyword: string) {
  const json = await datalabPost<{ results: { data: (DatalabPoint & { group: string })[] }[] }>(creds, `/category/keyword/${kind}`, {
    ...range,
    timeUnit: "month",
    category: FOOD_CATEGORY,
    keyword,
  });
  return json.results[0]?.data ?? [];
}

export interface SearchAdKeyword {
  relKeyword: string;
  /** 10 미만이면 "< 10" 문자열로 온다 */
  monthlyPcQcCnt: number | string;
  monthlyMobileQcCnt: number | string;
  monthlyAvePcClkCnt: number | string;
  monthlyAveMobileClkCnt: number | string;
  monthlyAvePcCtr: number | string;
  monthlyAveMobileCtr: number | string;
  plAvgDepth: number | string;
  compIdx: string;
}

async function searchAd<T>({ apiKey, secretKey, customerId }: SearchAdCredentials, method: "GET" | "POST", uri: string, query: Record<string, string> = {}, body?: object) {
  const timestamp = String(Date.now());
  const signature = createHmac("sha256", secretKey).update(`${timestamp}.${method}.${uri}`).digest("base64");
  return request<T>("searchad", `https://api.searchad.naver.com${uri}?${new URLSearchParams(query)}`, {
    method,
    headers: { "X-Timestamp": timestamp, "X-API-KEY": apiKey, "X-Customer": customerId, "X-Signature": signature, ...(body ? { "Content-Type": "application/json; charset=UTF-8" } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
}

/** 검색광고 API 키워드 도구: 월간 검색수 + 연관 키워드 (공백 없는 키워드만 허용) */
export async function searchAdKeywordTool(creds: SearchAdCredentials, hint: string) {
  const json = await searchAd<{ keywordList: SearchAdKeyword[] }>(creds, "GET", "/keywordstool", { hintKeywords: hint.replace(/\s+/g, ""), showDetail: "1" });
  return json.keywordList;
}

type Campaign = { nccCampaignId: string; name: string };

export const searchAdCampaigns = (creds: SearchAdCredentials) => searchAd<Campaign[]>(creds, "GET", "/ncc/campaigns", { campaignType: "WEB_SITE" });

/** 파워링크 광고그룹과 연결된 사이트 주소 */
export async function searchAdGroups(creds: SearchAdCredentials): Promise<AdGroup[]> {
  const [campaigns, channels] = await Promise.all([
    searchAdCampaigns(creds),
    searchAd<{ nccBusinessChannelId: string; channelKey?: string }[]>(creds, "GET", "/ncc/channels"),
  ]);
  const site = (id?: string) => {
    const key = channels.find((c) => c.nccBusinessChannelId === id)?.channelKey ?? "";
    return !key || /^https?:/.test(key) ? key : `https://${key}`;
  };
  const groups: AdGroup[] = [];
  // 호출 한도에 걸리지 않게 캠페인을 하나씩 본다
  for (const c of campaigns) {
    const list = await searchAd<{ nccAdgroupId: string; name: string; pcChannelId?: string; mobileChannelId?: string }[]>(creds, "GET", "/ncc/adgroups", { nccCampaignId: c.nccCampaignId });
    groups.push(...list.map((g) => ({ id: g.nccAdgroupId, name: g.name, campaign: c.name, site: site(g.pcChannelId ?? g.mobileChannelId) })));
  }
  return groups;
}

/** 파워링크 소재 하나를 꺼진 상태(userLock)로 등록 — 켜기 전에는 광고비가 나가지 않는다 */
export async function createSearchAd(creds: SearchAdCredentials, ad: { group: string; headline: string; description: string; url: string }) {
  const made = await searchAd<{ nccAdId: string }>(creds, "POST", "/ncc/ads", {}, {
    nccAdgroupId: ad.group,
    customerId: Number(creds.customerId),
    type: "TEXT_45",
    userLock: true,
    ad: { pc: { final: ad.url }, mobile: { final: ad.url }, headline: ad.headline, description: ad.description },
  });
  return made.nccAdId;
}
