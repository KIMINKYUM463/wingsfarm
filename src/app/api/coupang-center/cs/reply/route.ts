import { CenterError, coupang, handle, requireKeys, vendorPath } from "@/server/coupangCenter/relay";

export const runtime = "nodejs";

/** 사람이 확인한 답변을 쿠팡에 등록 */
export const POST = (req: Request) =>
  handle(async () => {
    const k = await requireKeys();
    const b = (await req.json().catch(() => ({}))) as { kind?: string; id?: string; content?: string; parentAnswerId?: string };
    const id = String(b.id ?? "").replace(/\D/g, "");
    const content = String(b.content ?? "").trim();
    if (!id) throw new CenterError("문의를 찾지 못했어요.");
    if (content.length < 5 || content.length > 1000) throw new CenterError("답변은 5~1000자로 써 주세요.");
    if (!k.wingId) throw new CenterError("답변하려면 '쿠팡 연결 설정'에 쿠팡윙 아이디를 넣어 주세요.");
    if (b.kind === "center") {
      await coupang(k, "POST", vendorPath(k.vendorId, `v4/vendors/{v}/callCenterInquiries/${id}/replies`), {}, {
        vendorId: k.vendorId, inquiryId: Number(id), content, replyBy: k.wingId, parentAnswerId: b.parentAnswerId ? Number(b.parentAnswerId) : undefined,
      });
    } else {
      await coupang(k, "POST", vendorPath(k.vendorId, `v4/vendors/{v}/onlineInquiries/${id}/replies`), {}, { vendorId: k.vendorId, content, replyBy: k.wingId });
    }
    return { ok: true };
  });
