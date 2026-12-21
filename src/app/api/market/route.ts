import { cleanTags, type MarketResult, type RegisterInput } from "@/lib/market";
import { linkProduct, supplier } from "@/server/autoOrder/run";
import { coupangCreateProduct, coupangPredictCategory, coupangProductConfigured } from "@/server/market/coupang";
import { publicImageUrls, type ImageFile } from "@/server/market/images";
import { naverConfigured, naverCreateProduct, naverSearchCategory } from "@/server/market/naver";
import { supabaseConfig } from "@/server/lever/supabaseStorage";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** GET → 어느 마켓에 올릴 수 있는지 */
export function GET() {
  return Response.json({ coupang: coupangProductConfigured(), naver: naverConfigured(), images: naverConfigured() || Boolean(supabaseConfig()), supplier: supplier()?.kind ?? null });
}

const MAX_IMAGE = 10 * 1024 * 1024;
const num = (v: unknown, min = 0) => Math.max(min, Math.round(Number(v) || 0));

function parseInput(raw: unknown): RegisterInput | string {
  const v = (raw ?? {}) as Record<string, unknown>;
  const name = String(v.name ?? "").trim().slice(0, 100);
  if (!name) return "상품명을 넣어 주세요.";
  const salePrice = num(v.salePrice);
  if (salePrice < 100) return "판매가를 넣어 주세요.";
  const sup = v.supplier as Record<string, unknown> | undefined;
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
    supplier: sup?.code ? { code: String(sup.code), optionCode: String(sup.optionCode ?? ""), name: String(sup.name ?? ""), option: String(sup.option ?? ""), qty: num(sup.qty, 1) } : undefined,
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
export async function POST(req: Request) {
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

    const [main, extra, detail] = await Promise.all([filesOf(form, "main"), filesOf(form, "extra"), filesOf(form, "detail")]);
    if (!main.length) return Response.json({ error: "대표 이미지(썸네일)를 넣어 주세요." }, { status: 400 });
    if (!detail.length) return Response.json({ error: "상세페이지 이미지를 넣어 주세요." }, { status: 400 });

    const urls = await publicImageUrls([main[0], ...extra, ...detail]);
    const images = { main: urls[0], extra: urls.slice(1, 1 + extra.length), detail: urls.slice(1 + extra.length) };

    const results: MarketResult[] = [];
    if (wantCoupang) {
      try {
        if (!coupangProductConfigured()) throw new Error("설정 → 연결 상태에서 쿠팡 윙 Open API 키와 윙 로그인 아이디를 넣어 주세요.");
        const r = await coupangCreateProduct(input, images);
        if (input.supplier) linkProduct(r.id, { label: input.name, ...input.supplier });
        results.push({ market: "coupang", ok: true, id: r.id, message: `등록 완료 · 승인 요청됨 (등록상품ID ${r.id})${r.warning ? ` — 쿠팡 안내: ${r.warning}` : ""}${input.supplier ? " · 자동 발주 연결됨" : ""}` });
      } catch (err) {
        results.push({ market: "coupang", ok: false, message: err instanceof Error ? err.message : String(err) });
      }
    }
    if (wantNaver) {
      try {
        if (!naverConfigured()) throw new Error("설정 → 연결 상태에서 스마트스토어(네이버 커머스API) 키를 넣어 주세요.");
        const id = await naverCreateProduct(input, images);
        results.push({ market: "naver", ok: true, id, message: `등록 완료 (상품번호 ${id})` });
      } catch (err) {
        results.push({ market: "naver", ok: false, message: err instanceof Error ? err.message : String(err) });
      }
    }
    return Response.json({ results });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
