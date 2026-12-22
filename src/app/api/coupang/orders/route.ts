import { withMember } from "@/server/member/request";
import { addDays, type WingOrdersResponse } from "@/lib/coupangWing";
import { WingError, getWingOrderRows, wingConfigured } from "@/lib/server/coupangWing";

/** 발주는 보통 며칠 안 주문만 — 길게 잡으면 호출 수만 늘어난다 */
const MAX_DAYS = 30;

const kstToday = () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * GET /api/coupang/orders?days=7 → 최근 N일(오늘 포함) 들어온 결제완료·상품준비중 주문 표.
 * 받는 분·주소가 들어 있어 서버에 저장하거나 캐시하지 않는다.
 */
export const GET = withMember(async (req: Request) => {
  if (!wingConfigured()) return Response.json({ configured: false } satisfies WingOrdersResponse);

  const days = Math.trunc(Number(new URL(req.url).searchParams.get("days") ?? 7));
  if (!(days >= 1 && days <= MAX_DAYS)) return Response.json({ configured: true, error: `기간은 1~${MAX_DAYS}일로 골라 주세요.` } satisfies WingOrdersResponse, { status: 400 });

  const to = kstToday();
  const from = addDays(to, -(days - 1));
  try {
    const rows = await getWingOrderRows(from, to);
    return Response.json({ configured: true, from, to, rows } satisfies WingOrdersResponse, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[coupang/orders]", err instanceof Error ? err.message : err);
    const error = err instanceof WingError ? err.message : "쿠팡 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
    return Response.json({ configured: true, error } satisfies WingOrdersResponse, { status: 502 });
  }
});
