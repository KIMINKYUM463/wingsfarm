import { clientIp, tooMany } from "@/lib/server/rateLimit";
import { AccountError, adoptPlaceKeys, checkLogin, deleteAccount, isAdminAccount, isPending, setPassword, signUp } from "@/server/member/accounts";
import { autoSignup, membersOn, passwordLogin, signupCode } from "@/server/member/context";
import { PLACE_COOKIE, readPlace } from "@/server/member/session";
import { cookies } from "next/headers";
import { GATE_COOKIE, appPassword, isValidGate } from "@/lib/server/appAuth";
import { clearSession, currentAccount, startSession } from "@/server/member/request";

const fail = (error: string, status = 400) => Response.json({ error }, { status });
const TEN_MIN = 10 * 60_000;

/** GET → 내 계정 (회원 웹사이트가 아니면 members: false) */
export async function GET() {
  if (!membersOn()) return Response.json({ members: false });
  const me = await currentAccount();
  if (me && passwordLogin()) return Response.json({ members: true, passwordLogin: true, email: isAdminAccount(me) ? "관리자" : "내 작업 공간" });
  return me ? Response.json({ members: true, email: me.email, ...(isPending(me) ? { pending: true } : {}) }) : fail("로그인이 필요합니다.", 401);
}

/** POST { action: signup | login | logout | password | delete } */
export async function POST(req: Request) {
  if (!membersOn()) return fail("회원 기능이 꺼져 있어요.", 404);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (passwordLogin() && body.action !== "logout") return fail("비밀번호로만 들어올 수 있어요.", 404);
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");
  const email = text("email").trim().toLowerCase().slice(0, 200);
  const password = text("password");
  const slow = () => fail("시도가 너무 많아요. 10분 뒤 다시 해 주세요.", 429);
  // 기본 가입 방식: 사이트 비밀번호를 먼저 넣은 브라우저만 가입·로그인할 수 있다
  if (autoSignup() && body.action !== "logout" && !isValidGate((await cookies()).get(GATE_COOKIE)?.value, appPassword())) return fail("사이트 비밀번호를 먼저 넣어 주세요.", 401);

  try {
    switch (body.action) {
      case "signup": {
        // ponytail: 횟수는 서버 메모리 기준. 서버를 여러 대로 늘리면 공용 저장소로 바꾼다
        if (tooMany(`signup:${clientIp(req)}`, 30, 60 * 60_000)) return slow();
        const code = signupCode();
        if (code && text("code").trim() !== code) return fail("가입 코드가 맞지 않아요.", 403);
        if (body.agree !== true) return fail("저장 동의에 체크해 주세요.");
        const account = await signUp(email, password);
        if (autoSignup()) await adoptPlaceKeys(account.id, readPlace((await cookies()).get(PLACE_COOKIE)?.value));
        await startSession(account);
        break;
      }
      case "login": {
        if (tooMany(`login:${email}`, 20, TEN_MIN) || tooMany(`login-ip:${clientIp(req)}`, 100, TEN_MIN)) return slow();
        const account = await checkLogin(email, password);
        if (!account) return fail("이메일 또는 비밀번호가 맞지 않아요.", 401);
        await startSession(account);
        break;
      }
      case "logout":
        await clearSession();
        // 다음에 들어올 때 사이트 비밀번호부터 다시 묻는다
        if (autoSignup()) (await cookies()).delete(GATE_COOKIE);
        break;
      case "password":
      case "delete": {
        const me = await currentAccount();
        if (!me) return fail("로그인이 필요합니다.", 401);
        if (tooMany(`login:${me.email}`, 20, TEN_MIN)) return slow();
        // 남의 손에 잠깐 들어간 브라우저로 바꾸거나 지우지 못하게 지금 비밀번호를 다시 확인
        if (!(await checkLogin(me.email, password))) return fail("지금 비밀번호가 맞지 않아요.", 403);
        if (body.action === "password") await startSession(await setPassword(me.id, text("next")));
        else {
          await deleteAccount(me.id);
          await clearSession();
        }
        break;
      }
      default:
        return fail("알 수 없는 요청");
    }
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof AccountError) return fail(err.message);
    throw err;
  }
}
