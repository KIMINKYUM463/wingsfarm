import { isAgriProduct } from "@/lib/agri";
import { CenterError, coupang, handle, requireKeys, vendorPath } from "@/server/coupangCenter/relay";

export const runtime = "nodejs";

/** 쿠팡 발주서 상태: 결제완료 → 상품준비중 → 배송지시 → 배송중 → 배송완료 */
const STATUSES = ["ACCEPT", "INSTRUCT", "DEPARTURE", "DELIVERING", "FINAL_DELIVERY"] as const;

type Sheet = {
  shipmentBoxId: number;
  orderId: number;
  orderedAt?: string;
  status?: string;
  deliveryCompanyName?: string;
  invoiceNumber?: string;
  receiver?: { name?: string; safeNumber?: string; receiverNumber?: string; addr1?: string; addr2?: string; postCode?: string };
  parcelPrintMessage?: string;
  orderItems?: { vendorItemId: number; vendorItemName?: string; sellerProductName?: string; sellerProductItemName?: string; shippingCount?: number; orderPrice?: number | { units?: number }; externalVendorSkuCode?: string; invoiceNumber?: string }[];
};

const money = (v: unknown) => (typeof v === "number" ? v : Number((v as { units?: number } | undefined)?.units ?? 0));

/** 기간(최대 31일)·상태의 쿠팡 주문을 상품 줄 단위로 */
export const GET = (req: Request) =>
  handle(async () => {
    const k = await requireKeys();
    const u = new URL(req.url);
    const from = u.searchParams.get("from") ?? "";
    const to = u.searchParams.get("to") ?? "";
    const status = u.searchParams.get("status") ?? "ACCEPT";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new CenterError("날짜를 확인해 주세요.");
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 31) throw new CenterError("한 번에 31일까지만 볼 수 있어요.");
    if (!STATUSES.includes(status as (typeof STATUSES)[number])) throw new CenterError("주문 상태를 확인해 주세요.");

    const sheets: Sheet[] = [];
    let token = "";
    for (let page = 0; page < 40; page++) {
      const r = await coupang<{ data?: Sheet[]; nextToken?: string }>(k, "GET", vendorPath(k.vendorId, "v5/vendors/{v}/ordersheets"), {
        createdAtFrom: `${from}+09:00`,
        createdAtTo: `${to}+09:00`,
        status,
        maxPerPage: 50,
        nextToken: token || undefined,
      });
      sheets.push(...(r.data ?? []));
      if (!r.nextToken) break;
      token = r.nextToken;
    }
    const rows = sheets.flatMap((s) =>
      (s.orderItems ?? []).map((it) => ({
        shipmentBoxId: s.shipmentBoxId,
        orderId: s.orderId,
        orderedAt: s.orderedAt ?? "",
        status: s.status ?? status,
        vendorItemId: it.vendorItemId,
        productName: it.sellerProductName ?? it.vendorItemName ?? "",
        optionName: it.sellerProductItemName ?? it.vendorItemName ?? "",
        qty: it.shippingCount ?? 0,
        price: money(it.orderPrice),
        sku: it.externalVendorSkuCode ?? "",
        receiver: {
          name: s.receiver?.name ?? "",
          phone: s.receiver?.safeNumber || s.receiver?.receiverNumber || "",
          zip: s.receiver?.postCode ?? "",
          address: [s.receiver?.addr1, s.receiver?.addr2].filter(Boolean).join(" "),
        },
        memo: s.parcelPrintMessage ?? "",
        carrier: s.deliveryCompanyName ?? "",
        invoiceNumber: it.invoiceNumber || s.invoiceNumber || "",
      })),
    );
    // 윙스팜은 농수산물 전용: 같은 계정의 화장품·공산품 주문은 숨기고 몇 개 숨겼는지만 알려 준다
    const agri = rows.filter((r) => isAgriProduct(`${r.productName} ${r.optionName}`));
    return { rows: agri, hidden: rows.length - agri.length };
  });
