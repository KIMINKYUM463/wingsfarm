import { tikhubApiKey, tikhubKeySource } from "@/lib/wings-shopping-v2/tikhub-key";

export const runtime = "nodejs";

/** TikHub 키 확인: 브라우저가 보낸 키(없으면 서버 키)로 TikHub 계정 정보를 불러 본다. 키 값·개인정보는 돌려주지 않는다 */
export async function GET() {
  const source = tikhubKeySource();
  const key = tikhubApiKey();
  if (!key) return Response.json({ ok: false, source, message: "TikHub 키가 없어요." });
  const res = await fetch("https://api.tikhub.io/api/v1/tikhub/user/get_user_info", { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
  if (!res) return Response.json({ ok: false, source, message: "TikHub 서버에 연결하지 못했어요." });
  const body = (await res.json().catch(() => null)) as { detail?: unknown; message?: string; data?: { user_data?: { balance?: number; free_credit?: number } } } | null;
  const detail = typeof body?.detail === "string" ? body.detail : JSON.stringify(body?.detail ?? body?.message ?? "").slice(0, 200);
  const u = body?.data?.user_data;
  return Response.json({
    ok: res.ok,
    status: res.status,
    source,
    balance: u?.balance ?? null,
    freeCredit: u?.free_credit ?? null,
    message: res.ok ? "키가 정상이에요." : res.status === 402 ? "잔액이 부족해요." : /expired|过期/i.test(detail) ? `키가 만료됐어요 (${detail})` : `키를 거부했어요 (${res.status}) ${detail}`,
  });
}
