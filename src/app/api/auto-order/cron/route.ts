import { isCronRequest } from "@/lib/server/appAuth";
import { runAllDue } from "@/server/autoOrder/run";
import { runAllCs } from "@/server/coupangCs/run";
import { freeSpace, sweepAll } from "@/server/lever/expire";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Vercel Cron 전용 (vercel.json) — 시각이 지난 예약이 있으면 쿠팡 주문을 모으고, 쿠팡 문의 자동 답변도 돌린다. 로그인 대신 CRON_SECRET으로 확인 */
export async function GET(req: Request) {
  if (!isCronRequest(req.headers.get("authorization"))) return Response.json({ error: "허용되지 않은 요청" }, { status: 401 });
  // 하루 한 번(한국 새벽 4시대 첫 실행) 등록이 끝난 상세페이지 정리도 함께
  const now = new Date();
  if (now.getUTCHours() === 19 && now.getUTCMinutes() < 10) await sweepAll().catch((err) => console.error("[상세페이지 정리]", err));
  await freeSpace().catch((err) => console.error("[용량 확보]", err));
  await runAllCs().catch((err) => console.error("[쿠팡 문의 자동 답변]", err));
  try {
    return Response.json({ ran: (await runAllDue()) ?? null });
  } catch (err) {
    console.error("[자동 발주 예약]", err);
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
