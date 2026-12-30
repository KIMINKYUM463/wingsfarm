/**
 * 회원 로그인 쿠키: `회원id.만료초.버전.서명`.
 * 비밀번호를 바꾸면 버전이 바뀌어 예전 쿠키가 모두 무효가 된다(버전 확인은 accounts.ts의 openSession).
 */
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { autoSignup, passwordLogin } from './context';

export const MEMBER_COOKIE = 'wf-member';
/** 브라우저 저장 공간을 회원별로 나누기 위한 표시 (비밀값 아님) */
export const UID_COOKIE = 'wf-uid';
export const SESSION_SEC = 30 * 24 * 60 * 60;
export const PLACE_COOKIE = 'wf-place';
export const PLACE_SEC = 400 * 24 * 60 * 60;

/** 관리자 비밀번호의 scrypt 해시(소금:값). 사이트 비밀번호를 섞어 만들어서, 사이트 비밀번호를 바꾸면 다시 만들어야 한다. ADMIN_PASSWORD를 넣으면 그것을 대신 쓴다 */
export const ADMIN_HASH = '8918b5c1273195fda23bc4bcbe4b89c1:a63eecf29c9543fdf6fdf73c65ff61cfc1f92b8b861e004c8c247c4e620ac932';

export const appSecret = () => {
  const s = process.env.APP_SECRET?.trim() || '';
  if (s.length >= 32) return s;
  // 저장소 열쇠를 아는 사람은 어차피 회원 자료를 다 볼 수 있으므로, 그 열쇠에서 만들어도 더 약해지지 않는다
  return passwordLogin() || autoSignup() ? `supabase:${process.env.SUPABASE_SERVICE_ROLE_KEY!.trim()}` : '';
};

/** 용도별로 다른 열쇠를 만든다 (쿠키 서명용과 키 암호화용이 섞이지 않게) */
export function deriveKey(purpose: string): Buffer {
  const secret = appSecret();
  if (!secret) throw new Error('APP_SECRET(32자 이상)이 필요해요.');
  return Buffer.from(hkdfSync('sha256', secret, 'wingsfarm', purpose, 32));
}

// 사이트·관리자 비밀번호를 바꾸면 예전 로그인이 모두 풀린다
const sessionPurpose = () => (passwordLogin() ? JSON.stringify(['session', process.env.APP_PASSWORD, process.env.ADMIN_PASSWORD ?? '', ADMIN_HASH]) : 'session');
const sign = (text: string, purpose = sessionPurpose()) => createHmac('sha256', deriveKey(purpose)).update(text).digest('base64url');

/** 이 브라우저의 자리 표시 — 로그아웃했다가 다시 들어와도 자기 키와 자료를 이어 쓰게 한다. 이것만으로는 로그인되지 않는다 */
export const createPlace = (id: string) => `${id}.${sign(id, 'place')}`;
export function readPlace(token: string | undefined): string | null {
  const id = /^([0-9a-f]{32})\.[\w-]{43}$/.exec(token ?? '')?.[1];
  return id && timingSafeEqual(Buffer.from(createPlace(id)), Buffer.from(token!)) ? id : null;
}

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
