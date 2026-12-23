import { clientIp, tooMany } from "@/lib/server/rateLimit";
import { AccountError, setAdmin } from "@/server/member/accounts";
import { membersOn, passwordLogin } from "@/server/member/context";
import { currentAccount } from "@/server/member/request";

const fail = (error: string, status: number) => Response.json({ error }, { status });

/** { password } → 이 계정을 관리자로 (회사 키 전부 사용), { off: true } → 일반 회원으로 */
export async function POST(req: Request) {
  if (!membersOn() || passwordLogin()) return fail("회원 방식을 켠 뒤에 쓸 수 있어요.", 404);
  const me = await currentAccount();
  if (!me) return fail("로그인이 필요합니다.", 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as { password?: unknown; off?: unknown };
  try {
    if (body.off === true) await setAdmin(me.id, null);
    else {
      if (tooMany(`admin-ip:${clientIp(req)}`, 10, 60 * 60_000)) return fail("시도가 너무 많아요. 나중에 다시 해 주세요.", 429);
      if (typeof body.password !== "string" || !(await setAdmin(me.id, body.password))) return fail("비밀번호가 맞지 않아요.", 403);
    }
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof AccountError) return fail(err.message, 403);
    throw err;
  }
}
