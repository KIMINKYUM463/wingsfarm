import { NextResponse, type NextRequest } from "next/server";
import { autoSignup, env, membersOn } from "@/server/member/context";
import { asAccount, openSession } from "@/server/member/accounts";
import { appSecret, MEMBER_COOKIE, readSession } from "@/server/member/session";
import { AUTH_COOKIE, GATE_COOKIE, appPassword, isValidGate, isValidSession, needsPassword } from "@/lib/server/appAuth";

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
    return route(request);
  }
  // 기본 가입 방식: 사이트 비밀번호 문을 먼저 지나야 한다 (그다음 이메일 로그인)
  const gate = !autoSignup() || isValidGate(request.cookies.get(GATE_COOKIE)?.value, password);
  // 여기서는 서명만 보고, 비밀번호 변경·탈퇴로 끊긴 로그인은 각 API가 다시 확인한다
  if (gate && (members ? readSession(request.cookies.get(MEMBER_COOKIE)?.value) : isValidSession(request.cookies.get(AUTH_COOKIE)?.value, password))) return route(request);

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

/**
 * 쇼핑숏폼(v2)은 ffmpeg·yt-dlp 라 Vercel 에서 못 돌린다. 배포판은 윙스팜AI Lite 와 같은 클라우드 엔진으로 넘긴다.
 * 엔진이 사용자를 구분하도록 브라우저별 ID 와 서명을 붙이고, 이 사이트 쿠키는 넘기지 않는다.
 * V2_ENGINE_URL 이 없는 내 PC 에서는 예전처럼 이 서버가 직접 처리한다.
 */
const ENGINE_PATH = "/api/wings-shopping-v2/";
const OWNER_COOKIE = "wingsfarm_owner";
const isOwnerId = (v?: string): v is string => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v ?? "");

function route(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith(ENGINE_PATH)) {
    if (process.env.V2_ENGINE_URL) return toEngine(request);
    if (process.env.VERCEL) return NextResponse.json({ error: "쇼핑숏폼 엔진이 아직 연결되지 않았어요." }, { status: 503 });
  }
  const response = NextResponse.next();
  if (!isOwnerId(request.cookies.get(OWNER_COOKIE)?.value)) {
    response.cookies.set(OWNER_COOKIE, crypto.randomUUID(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365 * 2,
    });
  }
  return response;
}

async function sign(secret: string, owner: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`lite:${owner}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 회원 모드면 그 회원의 키(관리자는 회사 키), 아니면 서버 키 */
async function geminiKey(request: NextRequest) {
  if (!membersOn()) return env("GEMINI_API_KEY")?.trim();
  const account = await openSession(request.cookies.get(MEMBER_COOKIE)?.value);
  return account ? asAccount(account, () => env("GEMINI_API_KEY")?.trim()) : undefined;
}

async function toEngine(request: NextRequest) {
  const secret = process.env.LITE_ENGINE_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "쇼핑숏폼 엔진이 아직 연결되지 않았어요." }, { status: 503 });
  const owner = request.cookies.get(OWNER_COOKIE)?.value;
  if (!isOwnerId(owner)) return NextResponse.json({ error: "페이지를 새로고침한 뒤 다시 시도해주세요." }, { status: 401 });
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  // 브라우저가 꾸민 서명 헤더는 지운다. 브라우저가 보낸 본인 키 헤더는 그대로 둔다
  for (const name of [...headers.keys()]) if (name.startsWith("x-wings-lite-")) headers.delete(name);
  if (!headers.get("x-wings-gemini-key")) {
    const gemini = await geminiKey(request);
    if (gemini) headers.set("x-wings-gemini-key", gemini);
  }
  headers.set("x-wings-lite-owner", owner);
  headers.set("x-wings-lite-sig", await sign(secret, owner));
  const url = new URL(request.nextUrl.pathname + request.nextUrl.search, process.env.V2_ENGINE_URL!.trim());
  return NextResponse.rewrite(url, { request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg|favicon.ico).*)"],
};
