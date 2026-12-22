/**
 * 회원 웹사이트 모드(MEMBERS=1)에서 "지금 누구의 요청인지"를 들고 다닌다.
 * - env('키'): 회원 모드면 그 회원이 넣은 키만, 아니면(내 PC 혼자 쓰기) 서버 환경변수.
 * - memberPrefix(): 저장 경로 앞에 붙는 회원별 폴더.
 * 회원을 모르는 채로 부르면 키는 없는 것으로, 저장소는 오류로 처리한다 — 실수로 남의 것이나 운영자 것을 쓰지 않게.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';

/** id가 null이면 회원 명부를 다루는 시스템 작업 */
interface MemberContext {
  id: string | null;
  keys: Record<string, string>;
}

// 라우트·러너가 서로 다른 번들로 묶여도 같은 저장소를 보게 한다
const g = globalThis as typeof globalThis & { __wingsfarmMember?: AsyncLocalStorage<MemberContext> };
const als = (g.__wingsfarmMember ??= new AsyncLocalStorage<MemberContext>());

export const membersOn = () => process.env.MEMBERS === '1';

export const runAsMember = <T>(id: string, keys: Record<string, string>, fn: () => T): T => als.run({ id, keys }, fn);
export const runAsSystem = <T>(fn: () => T): T => als.run({ id: null, keys: {} }, fn);

/** 키를 새로 저장한 요청이 바로 새 키를 보게 */
export function refreshKeys(keys: Record<string, string>) {
  const ctx = als.getStore();
  if (ctx) ctx.keys = keys;
}

export const memberId = () => als.getStore()?.id ?? null;

export const env = (key: string): string | undefined => (membersOn() ? als.getStore()?.keys[key] : process.env[key]);

/** 회원별 폴더 `members/<id>` (혼자 쓰기·시스템 작업이면 '') */
export function memberPrefix(): string {
  if (!membersOn()) return '';
  const ctx = als.getStore();
  if (!ctx) throw new Error('회원 정보 없이 저장소를 열 수 없어요.');
  return ctx.id === null ? '' : `members/${ctx.id}`;
}

/** 메모리에 기억해 두는 값의 회원별 열쇠 — 회원을 모르면 오류 */
export const memberKey = (key = '') => `${memberPrefix()}|${key}`;

/** 서버 디스크의 .data 폴더 (회원 모드면 .data/members/<id>) */
export const dataDir = () => path.join(process.cwd(), '.data', memberPrefix());

/** 숏폼 상품별 작업 파일(클립·업로드 사본) 폴더 */
export const shortformProductsDir = () => (membersOn() ? path.join(dataDir(), 'shortform-products') : path.join(process.cwd(), 'shortform', 'products'));

/** 하위 프로그램에 넘길 환경변수 — 회원 모드에서는 운영자 비밀값을 빼고 실행에 필요한 것만 */
const CHILD_ENV = /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|LC_ALL|NODE_ENV)$/i;
export const childEnv = (): NodeJS.ProcessEnv =>
  membersOn() ? (Object.fromEntries(Object.entries(process.env).filter(([k]) => CHILD_ENV.test(k))) as NodeJS.ProcessEnv) : process.env;
