/**
 * 회원 로그인 쿠키: `회원id.만료초.버전.서명`.
 * 비밀번호를 바꾸면 버전이 바뀌어 예전 쿠키가 모두 무효가 된다(버전 확인은 accounts.ts의 openSession).
 */
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

export const MEMBER_COOKIE = 'wf-member';
/** 브라우저 저장 공간을 회원별로 나누기 위한 표시 (비밀값 아님) */
export const UID_COOKIE = 'wf-uid';
export const SESSION_SEC = 30 * 24 * 60 * 60;

export const appSecret = () => {
  const s = process.env.APP_SECRET?.trim() || '';
  return s.length >= 32 ? s : '';
};

/** 용도별로 다른 열쇠를 만든다 (쿠키 서명용과 키 암호화용이 섞이지 않게) */
export function deriveKey(purpose: string): Buffer {
  const secret = appSecret();
  if (!secret) throw new Error('APP_SECRET(32자 이상)이 필요해요.');
  return Buffer.from(hkdfSync('sha256', secret, 'wingsfarm', purpose, 32));
}

const sign = (text: string) => createHmac('sha256', deriveKey('session')).update(text).digest('base64url');

export function createSession(id: string, version: string, now = Date.now()) {
  const body = `${id}.${Math.floor(now / 1000) + SESSION_SEC}.${version}`;
  return `${body}.${sign(body)}`;
}

/** 서명·만료만 확인한다 */
export function readSession(token: string | undefined, now = Date.now()): { id: string; version: string } | null {
  const m = /^([0-9a-f]{32})\.(\d{1,12})\.([0-9a-f]{16})\.([\w-]{43})$/.exec(token ?? '');
  if (!m || !appSecret()) return null;
  const expected = Buffer.from(sign(`${m[1]}.${m[2]}.${m[3]}`));
  const actual = Buffer.from(m[4]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return Number(m[2]) * 1000 > now ? { id: m[1], version: m[3] } : null;
}
