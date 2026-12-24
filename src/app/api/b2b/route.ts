import { withMember, currentAccount } from "@/server/member/request";
import { membersOn } from "@/server/member/context";
import { b2bAll, b2bMine, b2bSheet, b2bTracking, cancelMine, cancelOrder, markPaid, saveBank, saveLink, submitB2b } from "@/server/b2b/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** 혼자 쓰기면 나 = 운영자. 회원 웹사이트면 OPERATOR_EMAILS에 적힌 이메일만 */
async function who() {
  if (!membersOn()) return { email: "나", operator: true };
  const email = (await currentAccount())?.email ?? "";
  const ops = (process.env.OPERATOR_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return { email, operator: !!email && ops.includes(email) };
}

const status = async (operator: boolean) => ({ operator, ...(await b2bMine()), ...(operator && { admin: await b2bAll() }) });

/** GET /api/b2b → 내 턴업 발주 (운영자면 전체도) */
export const GET = withMember(async () => {
  try {
    return Response.json(await status((await who()).operator));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
});

const ID = /^TF-\d{6}-[0-9a-f]{6}$/;
const BOX = /^\d{1,20}$/;
const ids = (v: unknown) => (Array.isArray(v) ? v.map(String).filter((x) => ID.test(x)).slice(0, 1000) : []);

/** POST { action } — 수강생: link · submit · cancel / 운영자: bank · paid · unpaid · opcancel · sheet · tracking */
export const POST = withMember(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const { email, operator } = await who();
  try {
    let extra: Record<string, unknown> = {};
    switch (body.action) {
      case "link":
        if (!/^\d{1,20}$/.test(String(body.vendorItemId))) throw new Error("쿠팡 옵션이 올바르지 않아요.");
        await saveLink(String(body.vendorItemId), String(body.option ?? ""));
        break;
      case "submit":
        extra = { result: await submitB2b(email) };
        break;
      case "cancel":
        await cancelMine(String(body.id));
        break;
      default: {
        if (!operator) return Response.json({ error: "운영자만 할 수 있어요." }, { status: 403 });
        switch (body.action) {
          case "bank":
            await saveBank(String(body.bank ?? ""));
            break;
          case "paid":
          case "unpaid":
            await markPaid(ids(body.ids), body.action === "paid");
            break;
          case "opcancel":
            await cancelOrder(String(body.id));
            break;
          case "sheet":
            // 받는 분 정보가 든 행 — 화면이 바로 엑셀로 만들고, 서버에는 남기지 않는다
            return Response.json({ sheet: await b2bSheet(), ...(await status(true)) }, { headers: { "Cache-Control": "no-store" } });
          case "tracking": {
            const rows = (Array.isArray(body.rows) ? body.rows : [])
              .slice(0, 5000)
              .map((r) => r as Record<string, unknown>)
              .map((r) => ({ box: String(r.box ?? ""), courier: String(r.courier ?? "").slice(0, 40), invoice: String(r.invoice ?? "").slice(0, 40), name: String(r.name ?? "").slice(0, 40), phone: String(r.phone ?? "").slice(0, 30), product: String(r.product ?? "").slice(0, 200) }))
              .filter((r) => r.invoice && BOX.test(r.box));
            if (!rows.length) return Response.json({ error: "엑셀에서 거래처 주문번호와 운송장이 있는 줄을 찾지 못했어요.", ...(await status(true)) }, { status: 400 });
            extra = { result: await b2bTracking(rows) };
            break;
          }
          default:
            return Response.json({ error: "알 수 없는 요청" }, { status: 400 });
        }
      }
    }
    return Response.json({ ...extra, ...(await status(operator)) });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err), ...(await status(operator).catch(() => ({}))) }, { status: 502 });
  }
});
