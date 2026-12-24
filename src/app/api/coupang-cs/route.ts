import { withMember } from "@/server/member/request";
import { SELLER_TONES, type SellerTone } from "@/lib/coupangCs";
import { csStatus, draftOne, saveCsSettings, sendOne } from "@/server/coupangCs/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const KEY = /^(product|center):\d{1,20}$/;
const fail = (err: unknown, status = 502) => Response.json({ error: err instanceof Error ? err.message : String(err) }, { status });

/** GET → 설정·답을 기다리는 쿠팡 문의·보낸 답변 */
export const GET = withMember(async () => {
  try {
    return Response.json(await csStatus(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err);
  }
});

/** POST { action } — settings · draft(key) · send(key, content) */
export const POST = withMember(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (b.action === "settings") {
      const p = (b.settings ?? {}) as Record<string, unknown>;
      await saveCsSettings({
        ...(typeof p.on === "boolean" && { on: p.on }),
        ...(typeof p.tone === "string" && SELLER_TONES.some((t) => t.id === p.tone) && { tone: p.tone as SellerTone }),
        ...(typeof p.info === "string" && { info: p.info.slice(0, 3000) }),
      });
      return Response.json({ ok: true });
    }
    const key = String(b.key ?? "");
    if (!KEY.test(key)) return fail("문의 번호가 올바르지 않아요.", 400);
    if (b.action === "draft") return Response.json(await draftOne(key));
    if (b.action === "send") {
      await sendOne(key, String(b.content ?? "").slice(0, 2000));
      return Response.json({ ok: true });
    }
    return fail("알 수 없는 요청", 400);
  } catch (err) {
    return fail(err);
  }
});
