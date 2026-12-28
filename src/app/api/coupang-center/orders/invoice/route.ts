import { CenterError, coupang, handle, requireKeys, vendorPath } from "@/server/coupangCenter/relay";

export const runtime = "nodejs";

type Row = { shipmentBoxId: number; orderId: number; vendorItemId: number; deliveryCompanyCode: string; invoiceNumber: string };

/** 송장 등록 (상품준비중 주문만 가능) */
export const POST = (req: Request) =>
  handle(async () => {
    const k = await requireKeys();
    const b = (await req.json().catch(() => ({}))) as { rows?: Partial<Row>[] };
    const rows = (b.rows ?? [])
      .map((r) => ({
        shipmentBoxId: Number(r.shipmentBoxId),
        orderId: Number(r.orderId),
        vendorItemId: Number(r.vendorItemId),
        deliveryCompanyCode: String(r.deliveryCompanyCode ?? "").trim(),
        invoiceNumber: String(r.invoiceNumber ?? "").replace(/[^0-9A-Za-z-]/g, ""),
      }))
      .filter((r) => r.shipmentBoxId > 0 && r.orderId > 0 && r.vendorItemId > 0 && /^[A-Z_]{2,20}$/.test(r.deliveryCompanyCode) && r.invoiceNumber.length >= 6);
    if (!rows.length || rows.length > 50) throw new CenterError("등록할 송장(택배사·송장번호)을 1~50개 넣어 주세요.");
    const r = await coupang<{ data?: unknown }>(k, "POST", vendorPath(k.vendorId, "v4/vendors/{v}/orders/invoices"), {}, {
      vendorId: k.vendorId,
      orderSheetInvoiceApplyDtos: rows.map((x) => ({ ...x, splitShipping: false, preSplitShipped: false, estimatedShippingDate: "" })),
    });
    return { ok: true, result: r.data ?? r };
  });
