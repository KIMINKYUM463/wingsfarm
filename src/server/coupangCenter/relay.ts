import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { cookies } from "next/headers";

/**
 * 윙스팜 쿠팡센터 서버 공용.
 * - 쿠팡 키: 수강생 브라우저의 httpOnly 쿠키에 암호화(AES-256-GCM)해 둔다. DB에 저장하지 않는다.
 * - 쿠팡 호출: 쿠팡은 쿠팡윙에 등록한 IP만 받으므로 고정 IP 중계 서버(relay/coupang, Cloud Run)를 거친다.
 */
export type CoupangKeys = { businessName: string; vendorId: string; accessKey: string; secretKey: string; wingId: string };

const COOKIE = "cc_keys";
export const RELAY_IP = "34.64.109.137";

function secret() {
  const raw = process.env.COUPANG_KEY_SECRET?.trim();
  if (!raw) throw new CenterError("서버 설정(COUPANG_KEY_SECRET)이 없어요. 관리자에게 알려 주세요.", 500);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new CenterError("서버 설정(COUPANG_KEY_SECRET)이 올바르지 않아요.", 500);
  return key;
}

export class CenterError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function encryptKeys(keys: CoupangKeys) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secret(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(keys), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

export function decryptKeys(value: string): CoupangKeys | null {
  try {
    const buf = Buffer.from(value, "base64url");
    const d = createDecipheriv("aes-256-gcm", secret(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8"));
  } catch {
    return null;
  }
}

export async function readKeys() {
  const v = (await cookies()).get(COOKIE)?.value;
  return v ? decryptKeys(v) : null;
}

export async function requireKeys() {
  const k = await readKeys();
  if (!k) throw new CenterError("먼저 '쿠팡 연결 설정'에서 쿠팡 키를 등록해 주세요.", 401);
  return k;
}

export async function saveKeys(keys: CoupangKeys) {
  (await cookies()).set(COOKIE, encryptKeys(keys), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function clearKeys() {
  (await cookies()).delete(COOKIE);
}

const friendly = (status: number, data: unknown) => {
  const raw = JSON.stringify(data ?? "");
  const msg = (data as { message?: string } | null)?.message ?? "";
  if (/ip/i.test(raw) && /(not allowed|allow|허용)/i.test(raw))
    return `쿠팡이 접속을 막았어요. 쿠팡윙 → 판매자정보 → 추가판매정보 → OPEN API 키 [수정]에서 허용 IP에 ${RELAY_IP} 를 넣어 주세요.`;
  if (status === 401) return "쿠팡 키(Access·Secret Key)가 맞지 않아요. 키를 다시 확인해 주세요.";
  if (status === 403) return `권한이 없어요. 업체코드와 키가 같은 계정인지, 허용 IP(${RELAY_IP})를 넣었는지 확인해 주세요.`;
  if (status === 429) return "쿠팡 호출이 너무 많아요. 잠시 뒤 다시 시도해 주세요.";
  return `쿠팡 응답 ${status}${msg ? `: ${msg}` : ""}`;
};

/** 중계 서버로 쿠팡 API 호출. 2xx 가 아니면 알기 쉬운 문장으로 CenterError */
export async function coupang<T = unknown>(
  keys: Pick<CoupangKeys, "vendorId" | "accessKey" | "secretKey">,
  method: "GET" | "POST" | "PUT",
  path: string,
  query: Record<string, string | number | undefined> = {},
  body?: unknown,
): Promise<T> {
  const url = process.env.COUPANG_RELAY_URL?.trim();
  const token = process.env.COUPANG_RELAY_TOKEN?.trim();
  if (!url || !token) throw new CenterError("서버 설정(쿠팡 중계 서버)이 없어요. 관리자에게 알려 주세요.", 500);
  const res = await fetch(`${url}/call`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ ...keys, method, path, query, body }),
    signal: AbortSignal.timeout(40_000),
    cache: "no-store",
  }).catch(() => null);
  if (!res) throw new CenterError("쿠팡 중계 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.", 502);
  const out = (await res.json().catch(() => ({}))) as { status?: number; data?: unknown; error?: string };
  if (!res.ok || out.status === undefined) throw new CenterError(out.error ?? `중계 서버 오류(${res.status})`, 502);
  if (out.status < 200 || out.status >= 300) throw new CenterError(friendly(out.status, out.data), out.status >= 500 ? 502 : 400);
  return out.data as T;
}

/** API 라우트 공통 에러 처리 */
export async function handle(fn: () => Promise<unknown>) {
  try {
    return Response.json(await fn());
  } catch (e) {
    if (e instanceof CenterError) return Response.json({ error: e.message }, { status: e.status });
    console.error("[coupang-center]", e);
    return Response.json({ error: "처리 중 오류가 났어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
  }
}

export const vendorPath = (vendorId: string, rest: string) => `/v2/providers/openapi/apis/api/${rest.replace("{v}", encodeURIComponent(vendorId))}`;
