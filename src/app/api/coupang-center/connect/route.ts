import { RELAY_IP, clearKeys, coupang, handle, readKeys, saveKeys, CenterError, type CoupangKeys } from "@/server/coupangCenter/relay";

export const runtime = "nodejs";

const mask = (v: string) => (v ? `••••${v.slice(-4)}` : "");
const view = (k: CoupangKeys | null) =>
  k ? { connected: true, businessName: k.businessName, vendorId: k.vendorId, access: mask(k.accessKey), wingId: k.wingId, ip: RELAY_IP } : { connected: false, ip: RELAY_IP };

/** 쿠팡 연결 상태 (키는 끝 4자리만) */
export const GET = () => handle(async () => view(await readKeys()));

/** 키를 받아 쿠팡에 실제로 확인(출고지 조회)한 뒤에만 저장 */
export const POST = (req: Request) =>
  handle(async () => {
    const b = (await req.json().catch(() => ({}))) as Partial<CoupangKeys>;
    const k: CoupangKeys = {
      businessName: String(b.businessName ?? "").trim().slice(0, 60),
      vendorId: String(b.vendorId ?? "").trim(),
      accessKey: String(b.accessKey ?? "").trim(),
      secretKey: String(b.secretKey ?? "").trim(),
      wingId: String(b.wingId ?? "").trim().slice(0, 60),
    };
    if (!/^A\d{6,12}$/.test(k.vendorId)) throw new CenterError("업체코드는 A로 시작하는 번호예요 (예: A00123456).");
    if (!k.accessKey || !k.secretKey) throw new CenterError("Access Key와 Secret Key를 모두 넣어 주세요.");
    await coupang(k, "GET", "/v2/providers/marketplace_openapi/apis/api/v1/vendor/shipping-place/outbound", { pageNum: 1, pageSize: 1 });
    if (!k.wingId) {
      // 문의 답변에 쓰는 쿠팡윙 아이디: 등록된 상품에서 읽는다 (없으면 빈 값 → 화면에서 직접 입력)
      const list = await coupang<{ data?: { sellerProductId?: number; vendorUserId?: string }[] }>(k, "GET", "/v2/providers/seller_api/apis/api/v1/marketplace/seller-products", { vendorId: k.vendorId, maxPerPage: 1 }).catch(() => null);
      const first = list?.data?.[0];
      if (first?.vendorUserId) k.wingId = first.vendorUserId;
      else if (first?.sellerProductId) {
        const one = await coupang<{ data?: { vendorUserId?: string } }>(k, "GET", `/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/${first.sellerProductId}`).catch(() => null);
        k.wingId = one?.data?.vendorUserId ?? "";
      }
    }
    await saveKeys(k);
    return { ...view(k), message: "쿠팡 확인 성공 · 이 브라우저에 암호화해 저장했어요" };
  });

export const DELETE = () =>
  handle(async () => {
    await clearKeys();
    return view(null);
  });
