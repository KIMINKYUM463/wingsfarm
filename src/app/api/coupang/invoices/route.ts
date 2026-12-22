import { withMember } from "@/server/member/request";
import { COUPANG_COURIER_CODES, type WingInvoiceItem, type WingInvoiceResponse } from "@/lib/coupangWing";
import { WingError, uploadWingInvoices, wingConfigured } from "@/lib/server/coupangWing";

const CODES = new Set(Object.values(COUPANG_COURIER_CODES));
const ID = /^\d{1,20}$/;
const INVOICE = /^[\dA-Za-z-]{6,30}$/;
const MAX_ITEMS = 500;

function parseItems(value: unknown): WingInvoiceItem[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ITEMS) return null;
  const items: WingInvoiceItem[] = [];
  for (const v of value as Record<string, unknown>[]) {
    const item = {
      shipmentBoxId: String(v?.shipmentBoxId ?? ""),
      orderId: String(v?.orderId ?? ""),
      vendorItemId: String(v?.vendorItemId ?? ""),
      deliveryCompanyCode: String(v?.deliveryCompanyCode ?? ""),
      invoiceNumber: String(v?.invoiceNumber ?? ""),
      accept: v?.accept === true,
    };
    if (![item.shipmentBoxId, item.orderId, item.vendorItemId].every((id) => ID.test(id)) || !CODES.has(item.deliveryCompanyCode) || !INVOICE.test(item.invoiceNumber)) return null;
    items.push(item);
  }
  return items;
}

/** POST /api/coupang/invoices { items } → 쿠팡에 송장 등록 (결제완료 상자는 상품준비중 처리 먼저) */
export const POST = withMember(async (req: Request) => {
  if (!wingConfigured()) return Response.json({ configured: false } satisfies WingInvoiceResponse);
  const body = (await req.json().catch(() => null)) as { items?: unknown } | null;
  const items = parseItems(body?.items);
  if (!items) return Response.json({ configured: true, error: "보낼 송장 정보가 올바르지 않아요." } satisfies WingInvoiceResponse, { status: 400 });

  try {
    const boxes = await uploadWingInvoices(items);
    return Response.json({ configured: true, boxes } satisfies WingInvoiceResponse);
  } catch (err) {
    console.error("[coupang/invoices]", err instanceof Error ? err.message : err);
    const error = err instanceof WingError ? err.message : "쿠팡 서버에 연결하지 못했어요. 일부는 등록됐을 수 있으니 쿠팡 윙에서 확인해 주세요.";
    return Response.json({ configured: true, error } satisfies WingInvoiceResponse, { status: 502 });
  }
});
