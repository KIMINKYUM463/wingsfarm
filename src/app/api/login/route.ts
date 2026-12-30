import { autoSignup, membersOn, passwordLogin } from "@/server/member/context";
import { whichPassword } from "@/server/member/accounts";
import { enterPlace } from "@/server/member/request";
import { clientIp, tooMany } from "@/lib/server/rateLimit";
import { cookies } from "next/headers";
import { AUTH_COOKIE, AUTH_MAX_AGE, GATE_COOKIE, appPassword, gateToken, isValidPassword, sessionToken } from "@/lib/server/appAuth";

/** 틀렸을 때 바로 답하지 않아 비밀번호를 빠르게 대입해 보는 것을 늦춘다 */
const FAIL_DELAY_MS = 800;

/** POST /api/login { password } → 맞으면 로그인 쿠키 설정 */
export async function POST(req: Request) {
  if (passwordLogin()) {
    if (tooMany(`login-ip:${clientIp(req)}`, 30, 10 * 60_000)) return Response.json({ error: "시도가 너무 많아요. 10분 뒤 다시 해 주세요." }, { status: 429 });
    const { password: typed } = ((await req.json().catch(() => null)) ?? {}) as { password?: unknown };
    const who = typeof typed === "string" ? await whichPassword(typed.trim()) : null;
    if (!who) {
      await new Promise((r) => setTimeout(r, FAIL_DELAY_MS));
      return Response.json({ error: "비밀번호가 맞지 않아요." }, { status: 401 });
    }
    await enterPlace(who);
    return Response.json({ ok: true });
  }
  // 기본 가입 방식: 사이트(또는 관리자) 비밀번호로 문을 연다 → 그다음 이메일 로그인
  if (autoSignup()) {
    if (tooMany(`login-ip:${clientIp(req)}`, 30, 10 * 60_000)) return Response.json({ error: "시도가 너무 많아요. 10분 뒤 다시 해 주세요." }, { status: 429 });
    const { password: typed } = ((await req.json().catch(() => null)) ?? {}) as { password?: unknown };
    if (!(typeof typed === "string" && (await whichPassword(typed.trim())))) {
      await new Promise((r) => setTimeout(r, FAIL_DELAY_MS));
      return Response.json({ error: "비밀번호가 맞지 않아요." }, { status: 401 });
    }
    (await cookies()).set(GATE_COOKIE, gateToken(appPassword()), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: AUTH_MAX_AGE });
    return Response.json({ ok: true });
  }
  if (membersOn()) return Response.json({ error: "이메일로 로그인해 주세요." }, { status: 400 });
  const password = appPassword();
  if (!password) return Response.json({ ok: true });

  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  const input = typeof body.password === "string" ? body.password.trim() : "";
  if (!isValidPassword(input, password)) {
    await new Promise((r) => setTimeout(r, FAIL_DELAY_MS));
    return Response.json({ error: "비밀번호가 맞지 않아요." }, { status: 401 });
  }

  (await cookies()).set(AUTH_COOKIE, sessionToken(password), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
  return Response.json({ ok: true });
}
