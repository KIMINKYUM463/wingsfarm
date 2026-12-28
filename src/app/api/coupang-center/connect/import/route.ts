import { existsSync, readFileSync } from "node:fs";
import { CenterError, coupang, handle, RELAY_IP, saveKeys, type CoupangKeys } from "@/server/coupangCenter/relay";

export const runtime = "nodejs";

// 예전 PC용 쿠팡센터(셀스위치온 사이트 폴더 server.py)가 저장한 키 파일. 이 PC에서 돌릴 때만 있다
const LEGACY = process.env.COUPANG_LEGACY_KEY_FILE || "C:/Users/a/Downloads/셀스위치온 사이트-20261201T094953Z-1-001/셀스위치온 사이트/data/users/local/coupang.json";

const read = (): CoupangKeys | null => {
  if (!existsSync(LEGACY)) return null;
  try {
    const j = JSON.parse(readFileSync(LEGACY, "utf8"));
    return j?.vendorId && j?.accessKey && j?.secretKey
      ? { businessName: j.businessName ?? "", vendorId: j.vendorId, accessKey: j.accessKey, secretKey: j.secretKey, wingId: j.wingId ?? "" }
      : null;
  } catch {
    return null;
  }
};

/** 가져올 예전 설정이 있는지 (키는 돌려주지 않음) */
export const GET = () => handle(async () => ({ available: !!read() }));

/** 예전 설정을 쿠팡에 확인한 뒤 이 브라우저에 저장 */
export const POST = () =>
  handle(async () => {
    const k = read();
    if (!k) throw new CenterError("이 PC에 예전 쿠팡센터 설정이 없어요.");
    await coupang(k, "GET", "/v2/providers/marketplace_openapi/apis/api/v1/vendor/shipping-place/outbound", { pageNum: 1, pageSize: 1 });
    await saveKeys(k);
    return { connected: true, businessName: k.businessName, vendorId: k.vendorId, access: `••••${k.accessKey.slice(-4)}`, wingId: k.wingId, ip: RELAY_IP, message: "예전 설정을 가져와 쿠팡 확인까지 마쳤어요" };
  });
