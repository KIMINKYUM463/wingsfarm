/** 요청을 보낸 회원의 키·저장소로 작업을 돌린다. 회원 모드가 아니면 그대로 실행 */
import 'server-only';
import { cookies } from 'next/headers';
import { ADMIN_ID, asAccount, isPending, openPlace, openSession, type Account } from './accounts';
import { membersOn, passwordLogin } from './context';
import { createPlace, createSession, MEMBER_COOKIE, PLACE_COOKIE, PLACE_SEC, readPlace, SESSION_SEC, UID_COOKIE } from './session';

export class NotSignedIn extends Error {
  constructor() {
    super('로그인이 필요합니다.');
  }
}

export class NotApproved extends Error {
  constructor() {
    super('관리자 승인을 기다리고 있어요. 승인되면 쓸 수 있어요.');
  }
}

export const currentAccount = async () => openSession((await cookies()).get(MEMBER_COOKIE)?.value);

export async function startSession(account: Account) {
  const jar = await cookies();
  // 배포(production)에서는 https에서만 쿠키를 보낸다 (localhost는 브라우저가 예외로 허용)
  const base = { secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: SESSION_SEC } as const;
  jar.set(MEMBER_COOKIE, createSession(account.id, account.version), { ...base, httpOnly: true });
  // 비밀번호 로그인 방식은 브라우저마다 자리가 하나라, 브라우저에 저장된 예전 자료를 그대로 이어 쓴다
  if (passwordLogin()) jar.delete(UID_COOKIE);
  else jar.set(UID_COOKIE, account.id, base);
}

/** 비밀번호 로그인 방식: 관리자는 관리자 자리로, 나머지는 이 브라우저의 자리로 들어간다 */
export async function enterPlace(who: 'user' | 'admin') {
  const jar = await cookies();
  const account = await openPlace(who === 'admin' ? ADMIN_ID : readPlace(jar.get(PLACE_COOKIE)?.value));
  await startSession(account);
  if (who === 'user') jar.set(PLACE_COOKIE, createPlace(account.id), { secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', httpOnly: true, maxAge: PLACE_SEC });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(MEMBER_COOKIE);
  jar.delete(UID_COOKIE);
}

export async function asMember<T>(fn: () => T | Promise<T>): Promise<T> {
  if (!membersOn()) return fn();
  const account = await currentAccount();
  if (!account) throw new NotSignedIn();
  if (isPending(account)) throw new NotApproved();
  return asAccount(account, fn);
}

/** API 라우트 감싸개: export const GET = withMember(async (req) => …) */
export const withMember =
  <A extends unknown[]>(handler: (...args: A) => Response | Promise<Response>) =>
  async (...args: A): Promise<Response> => {
    try {
      return await asMember(() => handler(...args));
    } catch (err) {
      if (err instanceof NotSignedIn) return Response.json({ error: err.message }, { status: 401 });
      if (err instanceof NotApproved) return Response.json({ error: err.message, pending: true }, { status: 403 });
      throw err;
    }
  };
