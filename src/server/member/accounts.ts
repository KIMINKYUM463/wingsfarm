/**
 * 회원 명부 — 저장소의 `accounts/<id>.json` 한 사람당 한 파일. id는 이메일에서 만든 고정값.
 * 비밀번호는 scrypt 해시로, API 키는 APP_SECRET으로 암호화해(AES-256-GCM) 저장한다.
 */
import 'server-only';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { createData, listFiles, readJson, removeTree, updateJson } from '@/server/lever/store';
import { autoSignup, dataDir, memberId, passwordLogin, refreshKeys, runAsMember, runAsSystem } from './context';
import { ADMIN_HASH, deriveKey, readSession } from './session';

export interface Account {
  id: string;
  email: string;
  salt: string;
  hash: string;
  version: string;
  createdAt: string;
  keys?: string;
  /** 관리자 확인 표시. ADMIN_PASSWORD를 바꾸거나 지우면 저절로 무효가 된다 */
  admin?: string;
  /** 관리자 비밀번호를 틀린 시각들 */
  adminWrong?: number[];
  /** 가입 후 관리자 승인을 기다리는 중 (없으면 승인된 것: 이 기능 전에 가입한 회원) */
  pending?: boolean;
}

export class AccountError extends Error {}

const fileOf = (id: string) => `accounts/${id}.json`;
export const accountId = (email: string) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32);

const hashPassword = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );

async function newPassword(password: string) {
  if (password.length < 10 || password.length > 200) throw new AccountError('비밀번호는 10자 이상으로 정해 주세요.');
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: (await hashPassword(password, salt)).toString('hex'), version: randomBytes(8).toString('hex') };
}

/* ---------- 키 암호화 (회원 id를 함께 묶어, 다른 회원 파일로 옮겨 붙이면 풀리지 않는다) ---------- */
export function encryptKeys(id: string, keys: Record<string, string>) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey('member-keys'), iv).setAAD(Buffer.from(id));
  const data = Buffer.concat([cipher.update(JSON.stringify(keys), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
export function decryptKeys(id: string, text: string | undefined): Record<string, string> {
  if (!text) return {};
  const raw = Buffer.from(text, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', deriveKey('member-keys'), raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(id));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')) as Record<string, string>;
}

/* ---------- 명부 ---------- */
const readAccount = (id: string) => runAsSystem(() => readJson<Account | null>(fileOf(id), null));

const patchAccount = (id: string, patch: (a: Account) => Account) =>
  runAsSystem(() =>
    updateJson<Account | null>(fileOf(id), null, (a) => {
      if (!a) throw new AccountError('없는 회원이에요.');
      return patch(a);
    }),
  );

export async function signUp(email: string, password: string): Promise<Account> {
  const clean = email.trim().toLowerCase();
  if (clean.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new AccountError('이메일 주소를 확인해 주세요.');
  const id = accountId(clean);
  // 배포 사이트(기본 가입 방식)에서는 관리자가 승인해야 쓸 수 있다
  const account: Account = { id, email: clean, ...(await newPassword(password)), createdAt: new Date().toISOString(), ...(autoSignup() ? { pending: true } : {}) };
  // 같은 이메일로 동시에 가입해도 한 명만 만들어진다
  if (!(await runAsSystem(() => createData(fileOf(id), JSON.stringify(account))))) throw new AccountError('이미 가입한 이메일이에요.');
  return account;
}

export async function checkLogin(email: string, password: string): Promise<Account | null> {
  const account = await readAccount(accountId(email));
  // 없는 이메일도 같은 시간이 걸리게 해서 가입 여부가 드러나지 않게 한다
  const actual = await hashPassword(password.slice(0, 200), account?.salt ?? 'x');
  return account && timingSafeEqual(actual, Buffer.from(account.hash, 'hex')) ? account : null;
}

/** 쿠키 → 회원. 비밀번호를 바꿨거나 탈퇴했으면 null */
export async function openSession(token: string | undefined): Promise<Account | null> {
  const s = readSession(token);
  const account = s && (await readAccount(s.id));
  return account && account.version === s.version ? account : null;
}

export async function setPassword(id: string, password: string): Promise<Account> {
  const next = await newPassword(password);
  return (await patchAccount(id, (a) => ({ ...a, ...next })))!;
}

/** 지금 회원의 키를 바꾼다. 빈 값('')이면 지운다 */
export async function saveMemberKeys(patch: Record<string, string>) {
  const id = memberId();
  if (!id) throw new AccountError('로그인이 필요합니다.');
  let keys: Record<string, string> = {};
  await patchAccount(id, (a) => {
    keys = Object.fromEntries(Object.entries({ ...decryptKeys(id, a.keys), ...patch }).filter(([, v]) => v));
    return { ...a, keys: encryptKeys(id, keys) };
  });
  refreshKeys(keys);
}

/** 승인을 기다리는 회원인지 (관리자는 기다리지 않는다) */
export const isPending = (a: Account) => a.pending === true && !isAdminAccount(a);

/** 관리자: 가입 승인 */
export const approveAccount = (id: string) => patchAccount(id, ({ pending: _p, ...rest }) => rest);

/* ---------- 관리자 (회사 키를 쓰는 계정) ---------- */
const adminPassword = () => {
  const p = process.env.ADMIN_PASSWORD?.trim() ?? '';
  // 기본 가입 방식에서 ADMIN_PASSWORD가 없으면 예전 관리자 비밀번호(ADMIN_HASH)로 확인한다
  return p.length >= 4 ? p : autoSignup() ? ADMIN_HASH : '';
};
/** 이보다 짧으면 알아맞히기 쉬우므로, 처음 켠 계정 하나만 관리자가 될 수 있다 */
const LONG_ENOUGH = 10;
const MAX_WRONG = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const adminTag = (id: string, password: string) => createHmac('sha256', deriveKey('admin')).update(`${id}|${password}`).digest();

export function isAdminAccount(a: Account): boolean {
  if (passwordLogin()) return a.id === ADMIN_ID;
  const password = adminPassword();
  const tag = Buffer.from(a.admin ?? '', 'hex');
  return Boolean(password) && tag.length === 32 && timingSafeEqual(tag, adminTag(a.id, password));
}

/** 짧은 비밀번호의 자리를 맡는다. 비밀번호마다 한 자리라 번호를 바꾸면 새로 정해진다 */
async function claimAdmin(id: string, password: string): Promise<boolean> {
  const file = `admin/${adminTag('owner', password).toString('hex')}.json`;
  const claim = () => createData(file, JSON.stringify({ id }));
  return runAsSystem(async () => {
    if (await claim()) return true;
    const owner = (await readJson<{ id?: string } | null>(file, null))?.id;
    if (owner === id) return true;
    if (owner && (await readJson<Account | null>(fileOf(owner), null))) return false;
    await removeTree(file); // 탈퇴한 계정이 맡고 있던 자리
    return claim();
  });
}

/** 관리자 비밀번호가 맞으면 관리자로 표시한다. null이면 일반 회원으로 되돌린다. 하루에 5번 틀리면 그 계정은 하루 동안 잠긴다 */
export async function setAdmin(id: string, password: string | null): Promise<boolean> {
  if (password === null) {
    await patchAccount(id, ({ admin: _old, ...rest }) => rest);
    return true;
  }
  const right = adminPassword();
  const typed = password.trim().slice(0, 200);
  const ok = right === ADMIN_HASH ? (await whichPassword(typed)) === 'admin' : Boolean(right) && timingSafeEqual(adminTag(id, typed), adminTag(id, right));
  // 맞았는지 알려 주기 전에 시도부터 기록한다 (동시에 여러 번 넣어도 셈에서 빠지지 않게)
  await patchAccount(id, (a) => {
    const wrong = (a.adminWrong ?? []).filter((t) => Date.now() - t < DAY_MS);
    if (wrong.length >= MAX_WRONG) throw new AccountError('여러 번 틀려서 잠겼어요. 하루 뒤에 다시 해 주세요.');
    return { ...a, adminWrong: ok ? [] : [...wrong, Date.now()] };
  });
  if (!ok) return false;
  if (right.length < LONG_ENOUGH && !(await claimAdmin(id, right))) throw new AccountError('이미 다른 계정이 관리자로 쓰고 있어요.');
  await patchAccount(id, (a) => ({ ...a, admin: adminTag(id, right).toString('hex') }));
  return true;
}

/* ---------- 비밀번호 로그인 방식 (가입 없음) ---------- */
/** 관리자는 어느 기기에서 들어와도 같은 자리를 쓴다 */
export const ADMIN_ID = createHash('sha256').update('wingsfarm-admin').digest('hex').slice(0, 32);

const digest = (text: string) => createHash('sha256').update(text).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** 사이트 비밀번호면 'user', 관리자 비밀번호면 'admin', 둘 다 아니면 null */
export async function whichPassword(input: string, hash = ADMIN_HASH): Promise<'user' | 'admin' | null> {
  const site = process.env.APP_PASSWORD?.trim();
  if (!site || !input || input.length > 200) return null;
  if (same(input, site)) return 'user';
  const custom = process.env.ADMIN_PASSWORD?.trim();
  if (custom) return same(input, custom) ? 'admin' : null;
  const [salt, value] = hash.split(':');
  const actual = await new Promise<Buffer>((resolve, reject) =>
    scrypt(`${input}|${site}`, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
  return timingSafeEqual(actual, Buffer.from(value, 'hex')) ? 'admin' : null;
}

/** 로그인한 사람이 지금 비밀번호를 아는지 다시 확인 (비밀번호 로그인 방식이면 들어올 때 쓴 비밀번호) */
export const confirmPassword = async (me: Account, password: string): Promise<boolean> =>
  passwordLogin() ? (await whichPassword(password.trim())) === (isAdminAccount(me) ? 'admin' : 'user') : Boolean(await checkLogin(me.email, password));

/** 그 자리를 연다. 없으면 만든다 (id가 null이면 새 자리) */
export async function openPlace(id: string | null): Promise<Account> {
  const found = id && (await readAccount(id));
  if (found) return found;
  const next = id ?? randomBytes(16).toString('hex');
  const account: Account = { id: next, email: '', salt: '', hash: '', version: randomBytes(8).toString('hex'), createdAt: new Date().toISOString() };
  // 동시에 두 번 들어와 이미 만들어졌으면 그것을 쓴다
  return (await runAsSystem(() => createData(fileOf(next), JSON.stringify(account)))) ? account : (await readAccount(next))!;
}

// 관리자는 예전부터 쓰던 맨 위 폴더(함께 쓰던 자료)를 이어 쓴다
export const asAccount = <T>(a: Account, fn: () => T): T => {
  const admin = isAdminAccount(a);
  return runAsMember(a.id, decryptKeys(a.id, a.keys), fn, admin, (passwordLogin() && a.id === ADMIN_ID) || (autoSignup() && admin));
};

/** 예전 비밀번호 방식에서 이 브라우저가 쓰던 자리의 키를 새 계정으로 옮긴다 (새 계정에 이미 있는 키는 그대로) */
export async function adoptPlaceKeys(id: string, placeId: string | null) {
  const place = placeId && placeId !== ADMIN_ID ? await readAccount(placeId) : null;
  if (!place?.keys || place.email) return;
  const old = decryptKeys(place.id, place.keys);
  await patchAccount(id, (a) => ({ ...a, keys: encryptKeys(id, { ...old, ...decryptKeys(id, a.keys) }) }));
}

export async function listAccounts(): Promise<Account[]> {
  const names = await runAsSystem(() => listFiles('accounts'));
  const list = await Promise.all(names.filter((n) => /^[0-9a-f]{32}\.json$/.test(n)).map((n) => readAccount(n.slice(0, -5))));
  return list.filter((a): a is Account => a !== null);
}

/** 탈퇴: 명부를 먼저 지워 로그인을 끊고, 그 회원의 자료를 모두 지운다 */
export async function deleteAccount(id: string) {
  if (!/^[0-9a-f]{32}$/.test(id)) throw new AccountError('없는 회원이에요.');
  await runAsSystem(async () => {
    await removeTree(fileOf(id));
    await removeTree(`members/${id}`);
  });
  if (!process.env.VERCEL) await rm(runAsMember(id, {}, dataDir), { recursive: true, force: true });
}

/** 예약 실행용: 회원마다 자기 키·자기 저장소로 한 번씩. 한 명이 실패해도 나머지는 계속 */
export async function forEachMember(fn: () => Promise<unknown>) {
  // ponytail: 5명씩 순서대로. 회원이 수백 명이 되면 작업 대기열로 나눈다
  // 기본 가입 방식에서는 가입한 계정만 (예전 비밀번호 방식의 자리는 건너뛴다)
  const accounts = (await listAccounts()).filter((a) => (!autoSignup() || a.email) && !isPending(a));
  for (let i = 0; i < accounts.length; i += 5) {
    await Promise.all(
      accounts.slice(i, i + 5).map(async (a) => {
        try {
          await asAccount(a, fn);
        } catch (err) {
          console.error(`[회원 ${a.id.slice(0, 8)} 예약]`, err instanceof Error ? err.message : err);
        }
      }),
    );
  }
}
