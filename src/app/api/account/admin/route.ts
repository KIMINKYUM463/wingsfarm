import { clientIp, tooMany } from "@/lib/server/rateLimit";
import { adminReady, setAdmin } from "@/server/member/accounts";
import { membersOn } from "@/server/member/context";
import { currentAccount } from "@/server/member/request";

const TEN_MIN = 10 * 60_000;
const fail = (error: string, status: number) => Response.json({ error }, { status });

/** { password } → 이 계정을 관리자로 (회사 키 전부 사용), { off: true } → 일반 회원으로 */
export async function POST(req: Request) {
  if (!membersOn() || !adminReady()) return fail("관리자 모드를 쓸 수 없어요. 서버에 ADMIN_PASSWORD(10자 이상)를 먼저 넣어 주세요.", 404);
  const me = await currentAccount();
  if (!me) return fail("로그인이 필요합니다.", 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as { password?: unknown; off?: unknown };
  if (body.off === true) {
    await setAdmin(me.id, null);
    return Response.json({ ok: true });
  }
  if (tooMany(`admin:${me.id}`, 10, TEN_MIN) || tooMany(`admin-ip:${clientIp(req)}`, 20, TEN_MIN)) return fail("시도가 너무 많아요. 10분 뒤 다시 해 주세요.", 429);
  if (typeof body.password !== "string" || !(await setAdmin(me.id, body.password))) return fail("관리자 비밀번호가 맞지 않아요.", 403);
  return Response.json({ ok: true });
}
