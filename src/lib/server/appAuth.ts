/**
 * APP_PASSWORD 로그인 — 비밀번호를 맞히면 30일짜리 쿠키를 준다.
 * 쿠키에는 비밀번호가 아니라 비밀번호로 서명한 값을 넣으므로, 쿠키가 새어도 비밀번호는 드러나지 않고
 * 비밀번호를 바꾸면 기존 쿠키가 모두 무효가 된다.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const AUTH_COOKIE = "wf-auth";
export const AUTH_MAX_AGE = 30 * 24 * 60 * 60;
const SESSION_LABEL = "wingsfarm-session-v1";

export const appPassword = () => process.env.APP_PASSWORD?.trim() || "";

export const sessionToken = (password: string) => createHmac("sha256", password).update(SESSION_LABEL).digest("hex");

const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const isValidPassword = (input: string, password: string) => Boolean(password) && sameText(input, password);

/** Vercel Cron이 보내는 Authorization: Bearer <CRON_SECRET> 확인. 비밀값이 없으면 항상 거절 */
export const isCronRequest = (header: string | null, secret = process.env.CRON_SECRET?.trim() || "") => Boolean(secret && header) && sameText(header!, `Bearer ${secret}`);

/** 인터넷(Vercel)에 비밀번호 없이 올리면 누구나 고객 정보를 보거나 내 쿠팡에 쓸 수 있는 API */
export const needsPassword = (pathname: string, onVercel = Boolean(process.env.VERCEL)) => onVercel && /^\/api\/(auto-order|coupang|market)(\/|$)/.test(pathname);

export const isValidSession = (token: string | undefined, password: string) => Boolean(password && token) && sameText(token!, sessionToken(password));

/** 이메일 가입 방식의 사이트 비밀번호 문. 예전 방식의 wf-auth 쿠키로는 열리지 않게 이름·서명을 따로 쓴다. 로그아웃하면 지운다 */
export const GATE_COOKIE = "wf-gate";
export const gateToken = (password: string) => createHmac("sha256", password).update("wingsfarm-gate-v1").digest("hex");
export const isValidGate = (token: string | undefined, password: string) => Boolean(password && token) && sameText(token!, gateToken(password));
