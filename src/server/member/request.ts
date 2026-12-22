/** 요청을 보낸 회원의 키·저장소로 작업을 돌린다. 회원 모드가 아니면 그대로 실행 */
import 'server-only';
import { cookies } from 'next/headers';
import { asAccount, openSession, type Account } from './accounts';
import { membersOn } from './context';
import { createSession, MEMBER_COOKIE, SESSION_SEC, UID_COOKIE } from './session';

export class NotSignedIn extends Error {
  constructor() {
    super('로그인이 필요합니다.');
  }
}

export const currentAccount = async () => openSession((await cookies()).get(MEMBER_COOKIE)?.value);

export async function startSession(account: Account) {
  const jar = await cookies();
  // 배포(production)에서는 https에서만 쿠키를 보낸다 (localhost는 브라우저가 예외로 허용)
  const base = { secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: SESSION_SEC } as const;
  jar.set(MEMBER_COOKIE, createSession(account.id, account.version), { ...base, httpOnly: true });
  jar.set(UID_COOKIE, account.id, base);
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
      throw err;
    }
  };
