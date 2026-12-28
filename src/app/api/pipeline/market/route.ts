import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { normalizeKeyword } from "@/lib/keyword";
import { relevant, weightKg } from "@/lib/market";

/**
 * 쿠팡 경쟁 상품 시장가: 쿠팡 파트너스 검색 API로 품목 검색 상위 상품(가격·로켓배송·순위)을 받아 온다.
 * 파트너스 검색은 시간당 호출 수가 적어(약 50회) 품목별로 길게 캐시한다.
 * shortcut: 메모리 캐시라 서버를 다시 켜면 비워진다. 호출이 모자라면 파일/DB 캐시로 바꾼다.
 */
const CACHE_MS = 12 * 60 * 60 * 1000;
const cache = new Map<string, { data: Market; expires: number }>();
const HOST = "https://api-gateway.coupang.com";
const PATH = "/v2/providers/affiliate_open_api/apis/openapi/products/search";

type Item = { rank: number; title: string; price: number; kg: number | null; perKg: number | null; rocket: boolean; freeShip: boolean; image: string; link: string };
type Market = { query: string; items: Item[]; updatedAt: string };

function auth(accessKey: string, secretKey: string, query: string) {
  const iso = new Date().toISOString();
  const signed = `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  const sig = crypto.createHmac("sha256", secretKey).update(signed + "GET" + PATH + query).digest("hex");
  return `CEA algorithm=HmacSHA256, access-key=${accessKey}, signed-date=${signed}, signature=${sig}`;
}

export async function GET(req: NextRequest) {
  const q = normalizeKeyword(req.nextUrl.searchParams.get("q"));
  if (!q) return Response.json({ error: "검색어가 없어요." }, { status: 400 });
  const ak = process.env.COUPANG_PARTNERS_ACCESS_KEY?.trim();
  const sk = process.env.COUPANG_PARTNERS_SECRET_KEY?.trim();
  if (!ak || !sk) return Response.json({ error: "쿠팡 파트너스 키가 필요해요." }, { status: 503 });
  const hit = cache.get(q);
  if (hit && hit.expires > Date.now()) return Response.json(hit.data);

  const query = `keyword=${encodeURIComponent(q)}&limit=10`;
  const res = await fetch(`${HOST}${PATH}?${query}`, { headers: { Authorization: auth(ak, sk, query) }, cache: "no-store" }).catch(() => null);
  const json = res ? ((await res.json().catch(() => null)) as { rCode?: string; rMessage?: string; message?: string; data?: { productData?: Record<string, unknown>[] } } | null) : null;
  if (!res?.ok || !json || (json.rCode && json.rCode !== "0")) {
    console.error("[pipeline-market]", res?.status, JSON.stringify(json)?.slice(0, 300));
    const limited = res?.status === 429 || /limit|초과/i.test(json?.rMessage ?? json?.message ?? "");
    return Response.json({ error: limited ? "쿠팡 파트너스 검색 한도(시간당)를 넘었어요. 잠시 후 다시 시도해 주세요." : `쿠팡 파트너스 검색 오류(${res?.status ?? "네트워크"})${json?.rMessage ? `: ${json.rMessage}` : json?.message ? `: ${json.message}` : ""}` }, { status: 502 });
  }
  const items: Item[] = (json.data?.productData ?? [])
    .map((p) => {
      const title = String(p.productName ?? "");
      const price = Number(p.productPrice) || 0;
      const kg = weightKg(title);
      return { rank: Number(p.rank) || 0, title, price, kg, perKg: kg ? Math.round(price / kg) : null, rocket: !!p.isRocket, freeShip: !!p.isFreeShipping, image: String(p.productImage ?? ""), link: String(p.productUrl ?? "") };
    })
    .filter((i) => i.price > 0 && relevant(i.title, q));
  const data: Market = { query: q, items, updatedAt: new Date().toISOString() };
  cache.set(q, { data, expires: Date.now() + CACHE_MS });
  return Response.json(data);
}
