import { NextResponse, type NextRequest } from "next/server";
import { membersOn } from "@/server/member/context";
import { appSecret, MEMBER_COOKIE, readSession } from "@/server/member/session";
import { AUTH_COOKIE, appPassword, isValidSession, needsPassword } from "@/lib/server/appAuth";

/** 로그인 화면이 쓰는 주소는 로그인 없이 열린다 */
const PUBLIC_PATHS = new Set(["/login", "/api/login", "/api/account", "/assistant-robot.webp", "/api/auto-order/cron"]); // cron은 CRON_SECRET으로 따로 확인

/**
 * MEMBERS=1이면 가입한 회원만 들어온다. 아니면 APP_PASSWORD가 설정된 경우에만 사이트 전체(페이지 + API)를 잠근다.
 * 인터넷에 배포했을 때 남이 내 OpenAI·Gemini 키로 AI를 돌리는 것을 막기 위함.
 * 로그인 안 된 페이지 요청은 /login으로 보내고, API 요청은 401을 돌려준다.
 */
export function proxy(request: NextRequest) {
  const members = membersOn();
  const password = appPassword();
  const { pathname, search } = request.nextUrl;
  if (members) {
    if (!appSecret()) return NextResponse.json({ error: "서버 환경변수 APP_SECRET(32자 이상)을 넣어야 회원 웹사이트를 열 수 있어요." }, { status: 503 });
    // 다른 사이트가 회원 브라우저로 몰래 보내는 요청 차단
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && request.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: "허용되지 않은 요청" }, { status: 403 });
  }
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();
  if (!members && !password) {
    if (needsPassword(pathname)) return NextResponse.json({ error: "Vercel 환경변수에 APP_PASSWORD를 넣고 다시 배포해야 쓸 수 있어요. 비밀번호 없이는 누구나 주문을 볼 수 있어서 막아 두었어요." }, { status: 403 });
    return NextResponse.next();
  }
  // 여기서는 서명만 보고, 비밀번호 변경·탈퇴로 끊긴 로그인은 각 API가 다시 확인한다
  if (members ? readSession(request.cookies.get(MEMBER_COOKIE)?.value) : isValidSession(request.cookies.get(AUTH_COOKIE)?.value, password)) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg|favicon.ico).*)"],
};
