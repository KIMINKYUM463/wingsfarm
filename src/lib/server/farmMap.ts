/**
 * 전국 산지 지도 데이터 — 공공데이터포털 3종을 전부 받아 `.data/farm-map/sites.json`에 7일 보관한다.
 * 키: 공공데이터포털 일반 인증키 하나(DATA_GO_KR_KEY)로 세 API를 모두 부른다. API마다 "활용신청"은 따로 눌러야 한다.
 * 품질원 API(GAP·친환경)는 한 쪽에 최대 100건이라 한 번 받는 데 약 450번 호출·3~5분 걸린다.
 * 처음엔 백그라운드로 받고 화면은 진행률을 보여 준다. 기한이 지나면 옛 데이터를 보여 주면서 다시 받는다.
 */
import { env } from "@/server/member/context";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  describeUnknownShape,
  fromApcRow,
  fromEcoRow,
  fromGapRow,
  isCurrent,
  matchRegion,
  parseLooseJson,
  parsePage,
  xmlError,
  type FarmSite,
  type FarmSource,
  type Row,
  type SourceStatus,
} from "@/lib/farmMap";

const DIR = path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "farm-map");
const FILE = path.join(DIR, "sites.json");
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PAGES = 400;

interface SourceConfig {
  id: FarmSource;
  label: string;
  url: string;
  /** 활용신청 페이지 */
  applyUrl: string;
  /** 한 쪽에 받는 건수 (API가 허용하는 최대) */
  pageSize: number;
  /** 응답 형식 값 — 품질원 API는 대문자 "JSON"만 받는다 (소문자면 코드 10) */
  type: "json" | "JSON";
  toSite: (row: Row) => Omit<FarmSite, "region"> | null;
}

/** 품질원 API: 한 쪽 최대 100건 (넘으면 코드 22 PAGE MAX COUNT) */
const QUALITY_AGENCY = { pageSize: 100, type: "JSON" } as const;

export const SOURCE_CONFIGS: SourceConfig[] = [
  {
    id: "gap",
    label: "GAP 인증정보",
    url: "https://apis.data.go.kr/1543145/GAPCERTINFO/getCertDataList",
    applyUrl: "https://www.data.go.kr/data/15141807/openapi.do",
    ...QUALITY_AGENCY,
    toSite: fromGapRow,
  },
  {
    id: "eco",
    label: "친환경 인증정보",
    url: "https://apis.data.go.kr/1543145/ECFRDCERTINFO/getCertDataList",
    applyUrl: "https://www.data.go.kr/data/15141827/openapi.do",
    ...QUALITY_AGENCY,
    toSite: fromEcoRow,
  },
  {
    id: "apc",
    label: "산지유통센터(APC) 표준데이터",
    url: "https://api.data.go.kr/openapi/tn_pubr_public_agric_dist_cent_api",
    applyUrl: "https://www.data.go.kr/data/15114142/standard.do",
    pageSize: 1000,
    type: "json",
    toSite: fromApcRow,
  },
];

interface Snapshot {
  updatedAt: string;
  sources: SourceStatus[];
  sites: FarmSite[];
}

export interface LoadState {
  phase: "missingKey" | "loading" | "ready" | "error";
  /** 받는 중일 때 "GAP 인증정보 3/14쪽" */
  progress: string;
  snapshot: Snapshot | null;
  error: string;
}

/** 포털이 주는 "Encoding" 키를 넣어도 동작하게 한 번 풀어 둔다 */
function serviceKey() {
  const raw = env("DATA_GO_KR_KEY")?.trim() ?? "";
  if (!/%[0-9A-F]{2}/i.test(raw)) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export const farmMapConfigured = () => Boolean(serviceKey());

let memory: Snapshot | null = null;
let loading: Promise<void> | null = null;
let progress = "";
let lastError = "";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPage(config: SourceConfig, page: number) {
  const url = new URL(config.url);
  url.search = new URLSearchParams({ serviceKey: serviceKey(), pageNo: String(page), numOfRows: String(config.pageSize), type: config.type }).toString();
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000), cache: "no-store" });
  const text = await res.text();
  const xml = text.trimStart().startsWith("<") ? xmlError(text) : null;
  if (xml) throw new Error(xml);
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? "인증키가 틀렸거나 이 자료의 활용신청이 안 되어 있어요" : `응답 오류(${res.status})`);
  let json: unknown;
  try {
    json = parseLooseJson(text);
  } catch {
    throw new Error(`JSON이 아닌 응답이 왔어요: "${text.trim().slice(0, 80)}"`);
  }
  const parsed = parsePage(json);
  if (parsed.error) throw new Error(parsed.error);
  return parsed;
}

/** 설정의 연결 확인: 세 자료를 한 건씩 받아 본다 (자료마다 활용신청이 따로다) */
export async function checkFarmMapKey() {
  const tried = await Promise.allSettled(SOURCE_CONFIGS.map((c) => fetchPage({ ...c, pageSize: 1 }, 1)));
  const failed = tried.flatMap((t, i) => (t.status === "rejected" ? [`${SOURCE_CONFIGS[i].label}: ${t.reason instanceof Error ? t.reason.message : t.reason}`] : []));
  if (failed.length) throw new Error(failed.join("\n"));
  return "연결 정상 · 자료 3종 모두 받을 수 있어요";
}

/** 한 쪽이 잠깐 실패하면 한 번 더 */
async function fetchPageRetry(config: SourceConfig, page: number) {
  try {
    return await fetchPage(config, page);
  } catch {
    await sleep(1000);
    return fetchPage(config, page);
  }
}

/** 품질원 API는 한 쪽에 4초쯤 걸려 여러 쪽을 동시에 받는다 */
const CONCURRENCY = 4;

async function loadSource(config: SourceConfig, today: string): Promise<{ status: SourceStatus; sites: FarmSite[] }> {
  const status: SourceStatus = { id: config.id, label: config.label, applyUrl: config.applyUrl, count: 0, error: "" };
  const sites: FarmSite[] = [];
  const collect = (rows: Row[]) => {
    for (const site of rows.map(config.toSite)) {
      if (site && isCurrent(site, today)) sites.push({ ...site, region: matchRegion(site.address) });
    }
  };
  try {
    progress = `${config.label} 1쪽`;
    const first = await fetchPageRetry(config, 1);
    const unknown = describeUnknownShape(first.rows, first.rows.map(config.toSite).filter(Boolean).length);
    if (unknown) throw new Error(unknown);
    collect(first.rows);

    const pages = Math.min(first.total ? Math.ceil(first.total / config.pageSize) : 1, MAX_PAGES);
    const failed: number[] = [];
    for (let start = 2; start <= pages; start += CONCURRENCY) {
      const batch = Array.from({ length: Math.min(CONCURRENCY, pages - start + 1) }, (_, i) => start + i);
      const results = await Promise.allSettled(batch.map((page) => fetchPageRetry(config, page)));
      results.forEach((result, i) => (result.status === "fulfilled" ? collect(result.value.rows) : failed.push(batch[i])));
      progress = `${config.label} ${batch.at(-1)}/${pages}쪽`;
      await sleep(150);
    }
    if (failed.length) status.error = `${pages}쪽 중 ${failed.length}쪽을 받지 못했어요 (${failed.slice(0, 5).join(", ")}${failed.length > 5 ? " 등" : ""}쪽). 나머지는 반영됐어요.`;
  } catch (err) {
    status.error = err instanceof Error ? err.message : String(err);
  }
  if (status.error) console.error(`[farm-map] ${config.id}`, status.error);
  status.count = sites.length;
  return { status, sites };
}

async function readDisk(): Promise<Snapshot | null> {
  try {
    return JSON.parse(await readFile(FILE, "utf8")) as Snapshot;
  } catch {
    return null;
  }
}

async function reload() {
  const today = new Date().toISOString().slice(0, 10);
  const results = [];
  for (const config of SOURCE_CONFIGS) results.push(await loadSource(config, today));
  progress = "";
  const sites = dedupe(results.flatMap((r) => r.sites));
  const sources = results.map((r) => r.status);
  if (sites.length === 0) {
    lastError = sources.map((s) => `${s.label}: ${s.error || "0건"}`).join(" / ");
    return;
  }
  lastError = "";
  memory = { updatedAt: new Date().toISOString(), sources, sites };
  await mkdir(DIR, { recursive: true });
  await writeFile(FILE, JSON.stringify(memory));
}

/** 같은 인증번호가 여러 쪽에 걸쳐 오는 경우 */
function dedupe(sites: FarmSite[]) {
  const map = new Map<string, FarmSite>();
  for (const site of sites) map.set(site.id, site);
  return [...map.values()];
}

function startReload() {
  loading ??= reload()
    .catch((err) => {
      lastError = err instanceof Error ? err.message : String(err);
    })
    .finally(() => {
      loading = null;
    });
}

/** 지금 가진 데이터와 상태 — 없거나 오래됐으면 백그라운드로 받기 시작한다 */
export async function getFarmMapState(options: { refresh?: boolean } = {}): Promise<LoadState> {
  if (!farmMapConfigured()) return { phase: "missingKey", progress: "", snapshot: null, error: "" };
  memory ??= await readDisk();
  const stale = !memory || Date.now() - Date.parse(memory.updatedAt) > MAX_AGE_MS;
  if (options.refresh) {
    lastError = "";
    startReload();
  } else if (stale && !lastError) {
    startReload();
  }
  if (loading && !memory) return { phase: "loading", progress, snapshot: null, error: "" };
  if (!memory) return { phase: "error", progress: "", snapshot: null, error: lastError || "데이터를 받지 못했어요." };
  return { phase: loading ? "loading" : "ready", progress: loading ? progress : "", snapshot: memory, error: lastError };
}
