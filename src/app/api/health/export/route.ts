import { keysToText } from "@/lib/apiKeys";
import { MEMBER_ENV_KEYS } from "@/lib/envFile";
import { tooMany } from "@/lib/server/rateLimit";
import { confirmPassword } from "@/server/member/accounts";
import { membersOn, ownEnv } from "@/server/member/context";
import { currentAccount, withMember } from "@/server/member/request";

const fail = (error: string, status: number) => Response.json({ error }, { status });

/**
 * { password } → 내 키 전부를 메모장 글로. 키 원문이 나가는 유일한 곳이라
 * 회원 본인만, 지금 비밀번호를 다시 확인한 뒤에 준다.
 */
export const POST = withMember(async (req: Request) => {
  if (!membersOn()) return fail("회원 방식에서만 쓸 수 있어요.", 403);
  const me = await currentAccount();
  if (!me) return fail("로그인이 필요합니다.", 401);
  if (tooMany(`login:${me.email || me.id}`, 20, 10 * 60_000)) return fail("시도가 너무 많아요. 10분 뒤 다시 해 주세요.", 429);
  const { password } = ((await req.json().catch(() => null)) ?? {}) as { password?: unknown };
  if (typeof password !== "string" || !(await confirmPassword(me, password))) return fail("비밀번호가 맞지 않아요.", 403);

  const keys: Record<string, string> = {};
  for (const k of MEMBER_ENV_KEYS) {
    const value = ownEnv(k)?.trim(); // 공용(회사) 키는 절대 담지 않는다
    if (value) keys[k] = value;
  }
  if (!Object.keys(keys).length) return fail("저장된 키가 없어요. 먼저 키를 넣어 주세요.", 400);
  return Response.json({ text: keysToText(keys) }, { headers: { "Cache-Control": "no-store" } });
});
