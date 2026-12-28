import { coupang, handle, requireKeys, vendorPath } from "@/server/coupangCenter/relay";

export const runtime = "nodejs";

type Any = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const ymd = (d: Date) => new Date(d.getTime() + 9 * 36e5).toISOString().slice(0, 10);
const list = (r: unknown): Any[] => {
  const d = (r as Any)?.data as Any | Any[] | undefined;
  if (Array.isArray(d)) return d;
  return (d?.content as Any[]) ?? [];
};

/** 답변하지 않은 쿠팡 문의 (상품문의 + 고객센터 문의, 최근 7일) */
export const GET = () =>
  handle(async () => {
    const k = await requireKeys();
    const end = new Date();
    const start = new Date(end.getTime() - 6 * 864e5);
    const errors: string[] = [];
    const [online, center] = await Promise.all([
      coupang(k, "GET", vendorPath(k.vendorId, "v5/vendors/{v}/onlineInquiries"), {
        vendorId: k.vendorId, answeredType: "NOANSWER", inquiryStartAt: ymd(start), inquiryEndAt: ymd(end), pageNum: 1, pageSize: 50,
      }).catch((e: Error) => (errors.push(`상품문의: ${e.message}`), null)),
      coupang(k, "GET", vendorPath(k.vendorId, "v4/vendors/{v}/callCenterInquiries"), {
        vendorId: k.vendorId, partnerCounselingStatus: "NO_ANSWER", inquiryStartAt: ymd(start), inquiryEndAt: ymd(end), pageNum: 1, pageSize: 30,
      }).catch((e: Error) => (errors.push(`고객센터 문의: ${e.message}`), null)),
    ]);
    const items = [
      ...list(online).map((x) => ({
        kind: "product" as const,
        id: s(x.inquiryId),
        at: s(x.inquiryAt ?? x.createdAt),
        content: s(x.content),
        product: s(x.productName ?? x.sellerProductName ?? x.vendorItemName),
        orderId: s((x.orderIds as unknown[] | undefined)?.[0] ?? ""),
      })),
      ...list(center).map((x) => ({
        kind: "center" as const,
        id: s(x.inquiryId),
        at: s(x.inquiryAt ?? x.receiptAt ?? x.createdAt),
        content: s(x.content ?? x.inquiryContent),
        product: s(x.itemName ?? x.vendorItemName),
        orderId: s(x.orderId),
        parentAnswerId: s(((x.replies as Any[] | undefined)?.at(-1) as Any | undefined)?.answerId ?? ""),
      })),
    ].filter((x) => x.id);
    return { items, errors, wingId: k.wingId };
  });
