import { isCronRequest } from "@/lib/server/appAuth";
import { runAllDue } from "@/server/autoOrder/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Vercel Cron 전용 (vercel.json) — 시각이 지난 예약이 있으면 쿠팡 주문을 모은다. 로그인 대신 CRON_SECRET으로 확인 */
export async function GET(req: Request) {
  if (!isCronRequest(req.headers.get("authorization"))) return Response.json({ error: "허용되지 않은 요청" }, { status: 401 });
  try {
    return Response.json({ ran: (await runAllDue()) ?? null });
  } catch (err) {
    console.error("[자동 발주 예약]", err);
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
