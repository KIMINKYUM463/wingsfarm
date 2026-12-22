import { withMember } from "@/server/member/request";
import { cleanTags, type MarketResult, type RegisterInput } from "@/lib/market";
import { coupangCreateProduct, coupangPredictCategory, coupangProductConfigured, coupangRejection, waitUntilCopied } from "@/server/market/coupang";
import { publicImages, type ImageFile } from "@/server/market/images";
import { naverConfigured, naverCreateProduct, naverSearchCategory } from "@/server/market/naver";
import { supabaseConfig } from "@/server/lever/supabaseStorage";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** GET → 어느 마켓에 올릴 수 있는지 */
export const GET = withMember(() => {
  return Response.json({ coupang: coupangProductConfigured(), naver: naverConfigured(), images: naverConfigured() || Boolean(supabaseConfig()) });
});

const MAX_IMAGE = 10 * 1024 * 1024;
const num = (v: unknown, min = 0) => Math.max(min, Math.round(Number(v) || 0));

function parseInput(raw: unknown): RegisterInput | string {
  const v = (raw ?? {}) as Record<string, unknown>;
  const name = String(v.name ?? "").trim().slice(0, 100);
  if (!name) return "상품명을 넣어 주세요.";
  const salePrice = num(v.salePrice);
  if (salePrice < 100) return "판매가를 넣어 주세요.";
  return {
    name,
    optionName: String(v.optionName ?? "").trim().slice(0, 150),
    weight: String(v.weight ?? "").trim().slice(0, 30),
    count: num(v.count, 1),
    salePrice,
    originalPrice: Math.max(salePrice, num(v.originalPrice)),
    stock: Math.min(99999, num(v.stock, 1)),
    origin: String(v.origin ?? "국산").trim().slice(0, 50) || "국산",
    taxFree: v.taxFree !== false,
    deliveryFee: num(v.deliveryFee),
    returnFee: num(v.returnFee) || 5000,
    shipDays: Math.min(20, num(v.shipDays, 1)),
    tags: cleanTags(Array.isArray(v.tags) ? v.tags.join(",") : String(v.tags ?? "")),
    phone: String(v.phone ?? "").trim().slice(0, 20),
    coupangCategory: String(v.coupangCategory ?? "").replace(/\D/g, ""),
    naverCategory: String(v.naverCategory ?? "").replace(/\D/g, ""),
    coldFresh: v.coldFresh === true,
  };
}

async function filesOf(form: FormData, key: string): Promise<ImageFile[]> {
  const out: ImageFile[] = [];
  for (const f of form.getAll(key)) {
    if (!(f instanceof File) || !f.size) continue;
    if (f.size > MAX_IMAGE) throw new Error(`${f.name}: 이미지는 10MB 이하만 올릴 수 있어요.`);
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error(`${f.name}: JPG·PNG·WEBP만 올릴 수 있어요.`);
    out.push({ name: f.name, data: Buffer.from(await f.arrayBuffer()), type: f.type });
  }
  return out;
}

/**
 * POST JSON { action: "coupangCategory", name } · { action: "naverCategory", q }
 * POST multipart { input(JSON), markets("coupang,naver"), main, extra[], detail[] } → 등록
 */
export const POST = withMember(async (req: Request) => {
  try {
    if ((req.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await req.json()) as Record<string, unknown>;
      if (body.action === "coupangCategory") return Response.json({ category: await coupangPredictCategory(String(body.name ?? "").slice(0, 100)) });
      if (body.action === "naverCategory") return Response.json({ categories: await naverSearchCategory(String(body.q ?? "").slice(0, 40)) });
      return Response.json({ error: "알 수 없는 요청" }, { status: 400 });
    }

    const form = await req.formData();
    const input = parseInput(JSON.parse(String(form.get("input") ?? "{}")));
    if (typeof input === "string") return Response.json({ error: input }, { status: 400 });
    const markets = String(form.get("markets") ?? "").split(",");
    const wantCoupang = markets.includes("coupang");
    const wantNaver = markets.includes("naver");
    if (!wantCoupang && !wantNaver) return Response.json({ error: "올릴 마켓을 골라 주세요." }, { status: 400 });
    if (wantCoupang && !input.coupangCategory) return Response.json({ error: "쿠팡 카테고리를 정해 주세요 (자동 추천 버튼)." }, { status: 400 });
    if (wantNaver && !input.naverCategory) return Response.json({ error: "스마트스토어 카테고리를 골라 주세요." }, { status: 400 });

    const [main, extra, detail] = await Promise.all([filesOf(form, "main"), filesOf(form, "extra").then((x) => x.slice(0, 9)), filesOf(form, "detail")]);
    if (!main.length) return Response.json({ error: "대표 이미지(썸네일)를 넣어 주세요." }, { status: 400 });
    if (!detail.length) return Response.json({ error: "상세페이지 이미지를 넣어 주세요." }, { status: 400 });
    if (wantCoupang && !coupangProductConfigured()) return Response.json({ error: "설정 → 연결 상태에서 쿠팡 윙 Open API 키와 윙 로그인 아이디를 넣어 주세요." }, { status: 400 });
    if (wantNaver && !naverConfigured()) return Response.json({ error: "설정 → 연결 상태에서 스마트스토어(네이버 커머스API) 키를 넣어 주세요." }, { status: 400 });

    const pics = await publicImages([main[0], ...detail, ...extra]);
    const [mainUrl, ...rest] = pics.urls;
    const detailUrls = rest.slice(0, detail.length);
    const extraUrls = rest.slice(detail.length);

    const results: MarketResult[] = [];
    if (wantCoupang) {
      try {
        const r = await coupangCreateProduct(input, { main: mainUrl, extra: extraUrls, detail: detailUrls });
        const copied = await waitUntilCopied(r.id, pics.urls);
        const rejected = await coupangRejection(r.id);
        if (rejected) results.push({ market: "coupang", ok: false, id: r.id, message: `쿠팡이 반려했어요 (등록상품ID ${r.id}): ${rejected}` });
        else results.push({ market: "coupang", ok: true, id: r.id, message: `임시저장 완료 (등록상품ID ${r.id})${r.warning ? ` — 쿠팡 안내: ${r.warning}` : ""}` });
        // 쿠팡이 복사해 간 게 확인될 때만 지운다. 확인이 안 되면 상세페이지가 비지 않게 남겨 둔다
        if (copied && pics.remove) await pics.remove().catch(() => {});
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        results.push({ market: "coupang", ok: false, message });
        // 쿠팡이 분명히 거절했을 때만 지운다 (시간 초과면 실제로는 저장됐을 수 있다)
        if (message.startsWith("쿠팡:")) await pics.remove?.().catch(() => {});
      }
    }
    if (wantNaver) {
      try {
        const id = await naverCreateProduct(input, { main: mainUrl, extra: extraUrls, detail: detailUrls });
        results.push({ market: "naver", ok: true, id, message: `등록 완료 (상품번호 ${id})` });
      } catch (err) {
        results.push({ market: "naver", ok: false, message: err instanceof Error ? err.message : String(err) });
      }
    }
    return Response.json({ results });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
});
