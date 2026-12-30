/**
 * 회원 웹사이트 모드(MEMBERS=1)에서 "지금 누구의 요청인지"를 들고 다닌다.
 * - env('키'): 회원 모드면 그 회원이 넣은 키(무료 공용 키는 서버 것, 관리자는 전부 서버 것), 내 PC에서 혼자 쓰면 서버 환경변수. 회원 모드가 아닌 배포 사이트에서는 공용 키만.
 * - memberPrefix(): 저장 경로 앞에 붙는 회원별 폴더.
 * 회원을 모르는 채로 부르면 키는 없는 것으로, 저장소는 오류로 처리한다 — 실수로 남의 것이나 운영자 것을 쓰지 않게.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import { ENV_GROUPS, SERVER_ONLY_GROUPS, SHARED_GROUPS } from '@/lib/envFile';

/** id가 null이면 회원 명부를 다루는 시스템 작업 */
interface MemberContext {
  id: string | null;
  keys: Record<string, string>;
  /** 관리자 비밀번호로 확인한 계정 — 안 넣은 키는 회사(서버) 키를 쓴다 */
  admin?: boolean;
  /** 회원별 폴더 대신 맨 위 폴더를 쓴다 (비밀번호 로그인 방식의 관리자 — 예전에 함께 쓰던 자료를 이어 본다) */
  root?: boolean;
}

// 라우트·러너가 서로 다른 번들로 묶여도 같은 저장소를 보게 한다
const g = globalThis as typeof globalThis & { __wingsfarmMember?: AsyncLocalStorage<MemberContext> };
const als = (g.__wingsfarmMember ??= new AsyncLocalStorage<MemberContext>());

/** 배포 사이트에 저장소(Supabase)와 사이트 비밀번호(APP_PASSWORD)가 있다 */
const deployReady = () => Boolean(process.env.VERCEL) && ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'APP_PASSWORD'].every((k) => process.env[k]?.trim());

/**
 * 배포 사이트 기본: 이메일 가입 (가입 코드 = 사이트 비밀번호, 관리자 비밀번호로 관리자). MEMBERS=0이면 끈다.
 * MEMBERS=password면 예전 방식 — 가입 없이 사이트 비밀번호로 들어와 브라우저마다 자리가 생긴다.
 */
export const autoSignup = () => !process.env.MEMBERS?.trim() && deployReady();
export const passwordLogin = () => process.env.MEMBERS?.trim() === 'password' && deployReady();

export const membersOn = () => process.env.MEMBERS === '1' || autoSignup() || passwordLogin();

/** 가입 코드: SIGNUP_CODE, 없으면 기본 가입 방식에서는 사이트 비밀번호 (수강생만 가입) */
export const signupCode = () => process.env.SIGNUP_CODE?.trim() || (autoSignup() ? process.env.APP_PASSWORD!.trim() : '');

/** '내 API 키' 화면에서 키를 바꿀 수 있는지 — 배포 서버에서는 남이 못 바꾸게 막고, 회원 웹사이트와 내 PC 개발 서버만 허용한다 */
export const keysEditable = () => membersOn() || (process.env.NODE_ENV === 'development' && !process.env.VERCEL);

export const runAsMember = <T>(id: string, keys: Record<string, string>, fn: () => T, admin = false, root = false): T => als.run({ id, keys, admin, root }, fn);
export const runAsSystem = <T>(fn: () => T): T => als.run({ id: null, keys: {} }, fn);

/** 키를 새로 저장한 요청이 바로 새 키를 보게 */
export function refreshKeys(keys: Record<string, string>) {
  const ctx = als.getStore();
  if (ctx) ctx.keys = keys;
}

export const memberId = () => als.getStore()?.id ?? null;
export const isAdmin = () => membersOn() && als.getStore()?.admin === true;

/** 배포 사이트인데 회원 방식이 꺼져 있으면 누가 쓰는지 알 수 없다 → 공용 키(SHARED_GROUPS)만 열고 나머지 운영자(회사) 키는 막는다 */
export const ownerKeysBlocked = () => Boolean(process.env.VERCEL) && !membersOn();

const sharedGroupOf = new Map<string, readonly string[]>(SHARED_GROUPS.flatMap((g) => ENV_GROUPS[g].map((k) => [k, ENV_GROUPS[g]] as const)));

/** 관리자가 쓸 수 있는 회사 키 → 같은 계정에 속한 묶음. 묶음을 직접 다 넣었으면 회사 키를 섞지 않는다 */
const companyGroupOf = new Map<string, readonly string[]>([
  ...Object.entries(ENV_GROUPS)
    .filter(([g]) => !SERVER_ONLY_GROUPS.has(g))
    .flatMap(([, keys]) => keys.map((k) => [k, keys] as const)),
  ['COUPANG_WING_USER_ID', ENV_GROUPS.coupangWing],
  ['INSTAGRAM_USER_ID', ENV_GROUPS.instagram],
  ['TIKTOK_REDIRECT_URI', ENV_GROUPS.tiktok],
  ['REPLICATE_API_KEY', ENV_GROUPS.replicate],
  ['REPLICATE_TOKEN', ENV_GROUPS.replicate],
  ['FIGMA_ACCESS_TOKEN', ['FIGMA_ACCESS_TOKEN', 'FIGMA_FILE_ID']],
  ['FIGMA_FILE_ID', ['FIGMA_ACCESS_TOKEN', 'FIGMA_FILE_ID']],
  ['GOOGLE_API_KEY', ['GOOGLE_API_KEY']],
  ['FAL_KEY', ['FAL_KEY']],
]);

/** 회원 모드면 그 회원이 직접 넣은 키만 (공용 키 제외). 화면 표시·내보내기처럼 '내 키'만 다뤄야 할 때 쓴다 */
export const ownEnv = (key: string): string | undefined =>
  membersOn() ? als.getStore()?.keys[key] : ownerKeysBlocked() ? undefined : process.env[key];

export function env(key: string): string | undefined {
  const company = isAdmin() ? companyGroupOf.get(key) : undefined;
  if (company) return company.every((k) => ownEnv(k)?.trim()) ? ownEnv(key) : process.env[key]?.trim() || ownEnv(key);
  const group = (membersOn() ? als.getStore()?.id : ownerKeysBlocked()) ? sharedGroupOf.get(key) : undefined;
  // 자기 키를 다 넣었으면 그것을, 아니면 묶음째 공용 키를 쓴다 (서로 다른 계정의 키가 섞이지 않게)
  return group && !group.every((k) => ownEnv(k)?.trim()) ? process.env[key] : ownEnv(key);
}

/** 사용자가 안 넣어도 되는, 서버가 제공하는 공용 키 묶음 */
export const sharedReady = () => (membersOn() || ownerKeysBlocked() ? SHARED_GROUPS.filter((g) => ENV_GROUPS[g].every((k) => process.env[k]?.trim())) : []);

/** 회원별 폴더 `members/<id>` (혼자 쓰기·시스템 작업이면 '') */
export function memberPrefix(): string {
  if (!membersOn()) return '';
  const ctx = als.getStore();
  if (!ctx) throw new Error('회원 정보 없이 저장소를 열 수 없어요.');
  return ctx.id === null || ctx.root ? '' : `members/${ctx.id}`;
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
