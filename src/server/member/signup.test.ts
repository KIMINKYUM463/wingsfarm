/** 배포 사이트 기본: 이메일 가입 (가입 코드 = 사이트 비밀번호), 관리자 비밀번호로 관리자 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

for (const k of ['MEMBERS', 'APP_SECRET', 'SIGNUP_CODE', 'ADMIN_PASSWORD', 'SUPABASE_BUCKET']) delete process.env[k];
const LIVE = { VERCEL: '1', SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'service-key', APP_PASSWORD: 'site password' };
Object.assign(process.env, LIVE, { OPENAI_API_KEY: 'company-key' });

const files = new Map<string, string>();
globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
  const p = decodeURIComponent(new URL(input).pathname).replace('/storage/v1/object/', '');
  if (p === 'list/detail-page') {
    const { prefix } = JSON.parse(String(init.body)) as { prefix: string };
    const names = [...files.keys()].filter((k) => k.startsWith(`${prefix}/`)).map((k) => k.slice(prefix.length + 1));
    return Response.json(names.filter((n) => !n.includes('/')).map((name) => ({ name, id: 'id' })));
  }
  if (p.startsWith('authenticated/')) {
    const data = files.get(p.replace('authenticated/detail-page/', ''));
    return data === undefined ? Response.json({ statusCode: '404' }, { status: 400 }) : new Response(data);
  }
  if (init.method === 'DELETE') {
    for (const k of (JSON.parse(String(init.body)) as { prefixes: string[] }).prefixes) files.delete(k);
    return Response.json([]);
  }
  const key = p.replace('detail-page/', '');
  if (new Headers(init.headers).get('x-upsert') === 'false' && files.has(key)) return Response.json({ statusCode: '409', error: 'Duplicate' }, { status: 400 });
  files.set(key, String(init.body));
  return Response.json({});
}) as typeof fetch;

const acc = await import('./accounts');
const ctx = await import('./context');
const store = await import('@/server/lever/store');

test('MEMBERS가 없으면 이메일 가입이 기본 (사이트 비밀번호 문을 지난 뒤라 가입 코드는 따로 묻지 않음)', () => {
  assert.equal(ctx.autoSignup(), true);
  assert.equal(ctx.passwordLogin(), false);
  assert.equal(ctx.membersOn(), true);
  assert.equal(ctx.signupCode(), '');
  process.env.SIGNUP_CODE = 'own code';
  assert.equal(ctx.signupCode(), 'own code');
  delete process.env.SIGNUP_CODE;
  process.env.MEMBERS = '0';
  assert.equal(ctx.membersOn(), false);
  delete process.env.MEMBERS;
});

test('회원마다 자기 키·자기 자료, 예전 브라우저 자리의 키는 가입할 때 옮겨 온다', async () => {
  const place = await acc.openPlace(null);
  await acc.asAccount(place, () => acc.saveMemberKeys({ OPENAI_API_KEY: 'old-seat-key', COUPANG_VENDOR_ID: 'A1' }));
  const a = await acc.signUp('a@test.com', 'password-aaaa');
  const b = await acc.signUp('b@test.com', 'password-bbbb');
  await acc.asAccount(a, () => acc.saveMemberKeys({ OPENAI_API_KEY: 'a-new-key' }));
  await acc.adoptPlaceKeys(a.id, place.id);
  await acc.adoptPlaceKeys(b.id, acc.ADMIN_ID); // 관리자 자리는 옮기지 않는다
  const again = async (id: string) => (await acc.listAccounts()).find((x) => x.id === id)!;
  const key = async (id: string, k: string) => acc.asAccount(await again(id), () => ctx.env(k));
  assert.deepEqual([await key(a.id, 'OPENAI_API_KEY'), await key(a.id, 'COUPANG_VENDOR_ID')], ['a-new-key', 'A1'], '새 계정에 넣은 키가 우선');
  assert.equal(await key(b.id, 'OPENAI_API_KEY'), undefined, '회사 키는 일반 회원에게 안 쓰인다');
  await acc.asAccount(a, () => store.writeJson('projects/mine.json', { who: 'a' }));
  assert.ok(files.has(`members/${a.id}/projects/mine.json`));
  assert.equal(await acc.asAccount(await again(b.id), () => store.readJson('projects/mine.json', null)), null);
});

test('관리자 비밀번호(ADMIN_HASH)로 관리자가 되면 회사 키·예전 자료를 쓴다', async () => {
  files.set('projects/old.json', JSON.stringify({ who: 'old' }));
  const boss = await acc.signUp('boss@test.com', 'password-boss');
  assert.equal(await acc.setAdmin(boss.id, 'site password'), false, '사이트 비밀번호로는 관리자가 안 된다');
  process.env.ADMIN_PASSWORD = 'boss password long';
  assert.equal(await acc.setAdmin(boss.id, 'boss password long'), true);
  const me = (await acc.listAccounts()).find((x) => x.id === boss.id)!;
  assert.equal(acc.isAdminAccount(me), true);
  assert.equal(await acc.asAccount(me, () => ctx.env('OPENAI_API_KEY')), 'company-key');
  assert.deepEqual(await acc.asAccount(me, () => store.readJson('projects/old.json', null)), { who: 'old' });
  delete process.env.ADMIN_PASSWORD;
  assert.equal(acc.isAdminAccount(me), false, 'ADMIN_PASSWORD를 지우면 그 표시는 풀린다');
});

test('사이트 비밀번호 → 이메일 로그인 순서로만 들어온다', async () => {
  const { proxy } = await import('../../proxy');
  const { NextRequest } = await import('next/server');
  const { AUTH_COOKIE, GATE_COOKIE, gateToken, sessionToken } = await import('@/lib/server/appAuth');
  const session = await import('./session');
  const gate = `${GATE_COOKIE}=${gateToken('site password')}`;
  const oldAuth = `${AUTH_COOKIE}=${sessionToken('site password')}`;
  const member = `${session.MEMBER_COOKIE}=${session.createSession('c'.repeat(32), 'd'.repeat(16))}`;
  const go = async (cookie?: string) => proxy(new NextRequest('https://wingsfarm.test/orders', { headers: cookie ? { cookie } : {} }));
  const where = (r: Response) => r.headers.get('location') ?? (r.headers.get('x-middleware-next') ? 'next' : String(r.status));
  assert.match(where(await go()), /\/login\?next=%2Forders$/, '아무것도 없으면 로그인 화면(비밀번호)');
  assert.match(where(await go(gate)), /\/login/, '비밀번호만 넣었으면 이메일 로그인 화면');
  assert.match(where(await go(member)), /\/login/, '사이트 비밀번호 없이 회원 쿠키만으로는 못 들어온다');
  assert.match(where(await go(`${oldAuth}; ${member}`)), /\/login/, '예전 방식 쿠키(wf-auth)로는 비밀번호를 건너뛰지 못한다');
  assert.equal(where(await go(`${gate}; ${member}`)), 'next');
});

test('새로 가입하면 승인 대기, 관리자가 승인해야 풀리고 예전 회원·관리자는 기다리지 않는다', async () => {
  const fresh = await acc.signUp('new@test.com', 'password-new1');
  assert.equal(acc.isPending(fresh), true);
  assert.equal(acc.isPending({ ...fresh, pending: undefined }), false, '이 기능 전에 가입한 회원');
  process.env.ADMIN_PASSWORD = 'boss password long';
  assert.equal(await acc.setAdmin(fresh.id, 'boss password long'), true);
  assert.equal(acc.isPending((await acc.listAccounts()).find((x) => x.id === fresh.id)!), false, '관리자는 기다리지 않는다');
  delete process.env.ADMIN_PASSWORD;
  const other = await acc.signUp('wait@test.com', 'password-wait');
  await acc.approveAccount(other.id);
  assert.equal(acc.isPending((await acc.listAccounts()).find((x) => x.id === other.id)!), false);
});
