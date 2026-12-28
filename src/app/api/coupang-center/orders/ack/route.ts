import { CenterError, coupang, handle, requireKeys, vendorPath } from "@/server/coupangCenter/relay";

export const runtime = "nodejs";

/** 결제완료 주문을 상품준비중으로 (송장을 넣으려면 먼저 이 처리가 필요) */
export const POST = (req: Request) =>
  handle(async () => {
    const k = await requireKeys();
    const b = (await req.json().catch(() => ({}))) as { shipmentBoxIds?: unknown };
    const ids = Array.isArray(b.shipmentBoxIds) ? b.shipmentBoxIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0) : [];
    if (!ids.length || ids.length > 50) throw new CenterError("처리할 주문을 1~50개 골라 주세요.");
    const r = await coupang<{ data?: unknown }>(k, "PUT", vendorPath(k.vendorId, "v4/vendors/{v}/ordersheets/acknowledgement"), {}, { vendorId: k.vendorId, shipmentBoxIds: ids });
    return { ok: true, result: r.data ?? r };
  });
