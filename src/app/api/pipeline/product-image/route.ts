import { createHash } from "node:crypto";
import { publicUrl, saveFile } from "@/server/lever/storage";

export const runtime = "nodejs";

// 윙스팜 B2B 상품 사진 주소(이 호스트만)를 상세페이지 저장소로 복사해, AI 문구·AI 사진의 참고 사진으로 쓴다
const ALLOWED_HOST = "cdn3.yourlove.co.kr";

export async function POST(req: Request) {
  const { url } = (await req.json().catch(() => ({}))) as { url?: string };
  let u: URL;
  try {
    u = new URL(String(url));
  } catch {
    return Response.json({ error: "사진 주소가 올바르지 않아요." }, { status: 400 });
  }
  if (u.protocol !== "https:" || u.hostname !== ALLOWED_HOST) return Response.json({ error: "윙스팜 B2B 상품 사진만 가져올 수 있어요." }, { status: 400 });
  const r = await fetch(u, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const type = r?.headers.get("content-type") ?? "";
  if (!r?.ok || !/^image\/(jpeg|png|webp)/.test(type)) return Response.json({ error: "상품 사진을 받지 못했어요." }, { status: 502 });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 8_000_000) return Response.json({ error: "사진이 너무 커요." }, { status: 413 });
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const path = `uploads/pipeline/${createHash("sha1").update(u.href).digest("hex").slice(0, 16)}.${ext}`;
  await saveFile(path, buf);
  return Response.json({ path, url: publicUrl(path) });
}
