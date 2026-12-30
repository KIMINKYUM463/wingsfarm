/** 배포 사이트 MEMBERS=password (예전 방식): 가입 없이 비밀번호로 일반·관리자를 나누고, Supabase에 저장된다 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scryptSync } from 'node:crypto';

for (const k of ['MEMBERS', 'APP_SECRET', 'SIGNUP_CODE', 'ADMIN_PASSWORD', 'SUPABASE_BUCKET']) delete process.env[k];
const LIVE = { VERCEL: '1', SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'service-key', APP_PASSWORD: 'site password' };
Object.assign(process.env, LIVE, { OPENAI_API_KEY: 'company-key', MEMBERS: 'password' });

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
const session = await import('./session');
const store = await import('@/server/lever/store');

test('필요한 값이 하나라도 없거나 MEMBERS가 정해져 있으면 이 방식이 아니다', () => {
  assert.equal(ctx.passwordLogin(), true);
  for (const k of Object.keys(LIVE) as (keyof typeof LIVE)[]) {
    delete process.env[k];
    assert.equal(ctx.membersOn(), false, k);
    assert.equal(session.appSecret(), '', k);
    process.env[k] = LIVE[k];
  }
  for (const v of ['0', '1', '']) {
    process.env.MEMBERS = v;
    assert.equal(ctx.passwordLogin(), false);
  }
  process.env.MEMBERS = 'password';
});

test('비밀번호로 일반·관리자를 가른다', async () => {
  const salt = 'test-salt';
  const hash = `${salt}:${scryptSync('boss password|site password', salt, 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }).toString('hex')}`;
  assert.equal(await acc.whichPassword('site password', hash), 'user');
  assert.equal(await acc.whichPassword('boss password', hash), 'admin');
  for (const bad of ['', 'boss', 'boss password|site password', 'x'.repeat(300)]) assert.equal(await acc.whichPassword(bad, hash), null);
  process.env.ADMIN_PASSWORD = 'new boss';
  assert.equal(await acc.whichPassword('new boss', hash), 'admin');
  assert.equal(await acc.whichPassword('boss password', hash), null);
  // 키를 내보낼 때는 들어올 때 쓴 비밀번호를 다시 묻는다
  const [user, boss] = [await acc.openPlace(null), await acc.openPlace(acc.ADMIN_ID)];
  assert.deepEqual([await acc.confirmPassword(user, 'site password'), await acc.confirmPassword(user, 'new boss')], [true, false]);
  assert.deepEqual([await acc.confirmPassword(boss, 'new boss'), await acc.confirmPassword(boss, 'site password')], [true, false]);
  delete process.env.ADMIN_PASSWORD;
});

test('일반은 자기 키·자기 자료, 관리자는 회사 키·예전 자료', async () => {
  const again = async (id: string) => (await acc.listAccounts()).find((x) => x.id === id)!;
  files.set('projects/old.json', JSON.stringify({ who: 'old' }));
  const a = await acc.openPlace(null);
  const b = await acc.openPlace(null);
  const boss = await acc.openPlace(acc.ADMIN_ID);
  assert.notEqual(a.id, b.id);
  assert.equal((await acc.openPlace(acc.ADMIN_ID)).version, boss.version);
  assert.equal((await acc.openPlace(a.id)).id, a.id);

  await acc.asAccount(a, () => acc.saveMemberKeys({ OPENAI_API_KEY: 'a-own-key' }));
  const key = async (id: string) => acc.asAccount(await again(id), () => ctx.env('OPENAI_API_KEY'));
  assert.deepEqual([await key(a.id), await key(b.id), await key(boss.id)], ['a-own-key', undefined, 'company-key']);
  assert.ok(![...files.values()].some((v) => v.includes('a-own-key')));
  assert.equal(await acc.asAccount(boss, () => ctx.env('SUPABASE_SERVICE_ROLE_KEY')), undefined);

  const read = (who: typeof a) => acc.asAccount(who, () => store.readJson<{ who: string } | null>('projects/old.json', null));
  assert.deepEqual([await read(a), await read(boss)], [null, { who: 'old' }]);
  await acc.asAccount(a, () => store.writeJson('projects/mine.json', { who: 'a' }));
  assert.ok(files.has(`members/${a.id}/projects/mine.json`));
  // 관리자 표시를 붙여 넣어도 일반은 관리자가 되지 않는다
  assert.equal(acc.isAdminAccount({ ...a, admin: 'f'.repeat(64) }), false);
});

test('비밀번호를 바꾸면 로그인이 풀리지만 브라우저 자리는 남고, 자리 표시로는 로그인되지 않는다', () => {
  const id = 'a'.repeat(32);
  const token = session.createSession(id, 'b'.repeat(16));
  const place = session.createPlace(id);
  assert.equal(session.readSession(token)?.id, id);
  assert.equal(session.readSession(place), null);
  assert.equal(session.readPlace(`${acc.ADMIN_ID}${place.slice(32)}`), null);
  process.env.APP_PASSWORD = 'changed';
  assert.equal(session.readSession(token), null);
  assert.equal(session.readPlace(place), id);
  process.env.APP_PASSWORD = LIVE.APP_PASSWORD;
});
