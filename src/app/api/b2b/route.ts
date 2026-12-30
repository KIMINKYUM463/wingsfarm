import { withMember } from "@/server/member/request";
import { saveLink, saveSelf, submitTurnup, syncTurnupTracking, turnupStatus } from "@/server/b2b/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const fail = (err: unknown) => Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });

/** GET /api/b2b → 턴업팜 연결·예치금·상품·연결·쿠팡 발주 */
export const GET = withMember(async () => {
  try {
    return Response.json(await turnupStatus());
  } catch (err) {
    return fail(err);
  }
});

/** POST { action } — link(name, option) · submit · tracking */
export const POST = withMember(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    let result: unknown;
    switch (body.action) {
      case "link": {
        const name = String(body.name ?? "").slice(0, 300);
        const option = String(body.option ?? "");
        if (!name || !option) throw new Error("연결할 상품을 골라 주세요.");
        // "self" = 직접 소싱 (턴업팜 발주 안 함). 턴업 상품을 고르면 직접 소싱 표시는 푼다
        if (option === "self") await saveSelf(name, true);
        else {
          await saveLink(name, option);
          await saveSelf(name, false);
        }
        break;
      }
      case "submit":
        result = await submitTurnup();
        break;
      case "tracking":
        result = await syncTurnupTracking();
        break;
      default:
        return Response.json({ error: "알 수 없는 요청" }, { status: 400 });
    }
    return Response.json({ result, ...(await turnupStatus()) });
  } catch (err) {
    return fail(err);
  }
});
