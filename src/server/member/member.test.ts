import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// 저장소·비밀값을 임시로 정한 뒤 불러온다 (진짜 .data는 건드리지 않는다)
const cwd = process.cwd();
const dir = mkdtempSync(path.join(tmpdir(), 'wf-member-'));
process.chdir(dir);
Object.assign(process.env, { MEMBERS: '1', APP_SECRET: 'x'.repeat(40), LEVER_DATA_DIR: path.join(dir, 'lever'), OPENAI_API_KEY: 'owner-key' });
for (const k of ['VERCEL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) delete process.env[k];

const acc = await import('./accounts.ts');
const ctx = await import('./context.ts');
const session = await import('./session.ts');
const store = await import('@/server/lever/store');
const { isPublicIp, fetchPublic } = await import('./fetchPublic.ts');
const auto = await import('@/server/autoOrder/run');
const publish = await import('@/server/social/publish');

after(() => {
  process.chdir(cwd);
  rmSync(dir, { recursive: true, force: true });
});

const PW = 'correct horse 1';
const a = await acc.signUp('A@example.com ', PW);
const b = await acc.signUp('b@example.com', PW);

test('가입·로그인', async () => {
  await assert.rejects(acc.signUp('a@EXAMPLE.com', PW), /이미 가입/);
  await assert.rejects(acc.signUp('c@example.com', 'short'), /10자/);
  const twice = await Promise.allSettled([acc.signUp('d@example.com', PW), acc.signUp('d@example.com', PW)]);
  assert.equal(twice.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await acc.checkLogin('a@example.com', PW))?.id, a.id);
  assert.equal(await acc.checkLogin('a@example.com', PW + 'x'), null);
  assert.equal(await acc.checkLogin('nobody@example.com', PW), null);
});

test('쿠키: 위조·만료·비밀번호 변경 뒤 무효', async () => {
  const token = session.createSession(b.id, b.version);
  assert.equal((await acc.openSession(token))?.id, b.id);
  assert.equal(await acc.openSession(token.replace(b.id, a.id)), null);
  assert.equal(session.readSession(token, Date.now() + 31 * 86400_000), null);
  const changed = await acc.setPassword(b.id, PW + '2');
  assert.equal(await acc.openSession(token), null);
  assert.ok(await acc.openSession(session.createSession(b.id, changed.version)));
});

test('키: 회원별로만 보이고 운영자 키로 대신하지 않으며 암호화된다', async () => {
  assert.equal(ctx.env('OPENAI_API_KEY'), undefined);
  await acc.asAccount(a, async () => {
    assert.equal(ctx.env('OPENAI_API_KEY'), undefined);
    await acc.saveMemberKeys({ OPENAI_API_KEY: 'key-of-a' });
    assert.equal(ctx.env('OPENAI_API_KEY'), 'key-of-a');
  });
  acc.asAccount(b, () => assert.equal(ctx.env('OPENAI_API_KEY'), undefined));
  const saved = readFileSync(path.join(dir, 'lever', 'accounts', `${a.id}.json`), 'utf8');
  assert.ok(!saved.includes('key-of-a') && !saved.includes(PW));
  // A의 암호문을 B에게 옮겨 붙여도 풀리지 않는다
  assert.throws(() => acc.decryptKeys(b.id, (JSON.parse(saved) as { keys: string }).keys));
  // 하위 프로그램에도 운영자 키가 넘어가지 않는다
  assert.equal(ctx.childEnv().OPENAI_API_KEY, undefined);
});

test('키 하나를 넣고·바꾸고·지우면 쓰는 곳 모두에 바로 반영된다', async () => {
  const { openaiClient } = await import('@/lib/server/openai');
  const { getGeminiApiKey, getApiKeyInfo } = await import('@/server/lever/settings');
  const { geminiApiKey } = await import('@/server/shortform/geminiTts');
  const { replicateToken, hasAiSceneProvider } = await import('@/server/shortform/aiScene');
  await acc.asAccount(b, async () => {
    for (const v of ['first', 'second', '']) {
      await acc.saveMemberKeys({ OPENAI_API_KEY: v, GEMINI_API_KEY: v, REPLICATE_API_TOKEN: v });
      const want = v || undefined;
      assert.equal(openaiClient()?.apiKey, want);
      assert.equal((await getGeminiApiKey()) ?? undefined, want);
      assert.equal(Boolean(await getApiKeyInfo()), Boolean(v));
      assert.equal(geminiApiKey(), want);
      assert.equal(replicateToken() || undefined, want);
      assert.equal(hasAiSceneProvider(), Boolean(v));
    }
  });
});

test('회원 키는 env()로만 읽고, 모든 키가 화면에 있다', async () => {
  const { ENV_GROUPS, MEMBER_ENV_KEYS } = await import('@/lib/envFile');
  const { KEY_ITEMS } = await import('@/lib/apiKeys');
  const direct = new RegExp(`process\\.env(\\.|\\[['"])(${[...MEMBER_ENV_KEYS].join('|')})\\b`);
  for (const file of readdirSync(path.join(cwd, 'src'), { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || /\.test\.ts$/.test(file)) continue;
    assert.ok(!direct.test(readFileSync(path.join(cwd, 'src', file), 'utf8')), `${file}: 회원 키는 env('이름')으로 읽어야 해요`);
  }
  const shown = new Set<string>(KEY_ITEMS.flatMap((i) => [i.key, ...(i.also ?? [])]));
  assert.deepEqual(Object.keys(ENV_GROUPS).filter((g) => !shown.has(g)), ['pexels', 'youtubeUpload', 'instagram', 'tiktok', 'threads', 'serpapi', 'passwordLock'], '업로드 키는 자동 업로드를 뺀 뒤 화면에서 숨겼다');
});

test('관리자 모드: 비밀번호를 아는 계정만 켜지고, 비밀번호를 바꾸면 풀린다', async () => {
  const again = async (id = b.id) => (await acc.listAccounts()).find((x) => x.id === id)!;
  const key = async (id = b.id) => acc.asAccount(await again(id), () => ctx.env('OPENAI_API_KEY'));
  for (const who of [a, b]) await acc.asAccount(who, () => acc.saveMemberKeys({ OPENAI_API_KEY: '' }));
  delete process.env.ADMIN_PASSWORD;
  assert.equal(await acc.setAdmin(b.id, ''), false);
  process.env.ADMIN_PASSWORD = 'company admin 1';
  assert.equal(await acc.setAdmin(b.id, 'company admin 2'), false);
  assert.equal(await key(), undefined);
  assert.equal(await acc.setAdmin(b.id, 'company admin 1'), true);
  assert.equal(await acc.setAdmin(a.id, 'company admin 1'), true); // 긴 비밀번호는 여러 계정이 쓸 수 있다
  assert.equal(await key(), 'owner-key');
  // 표시를 다른 회원에게 옮겨 붙여도 통하지 않는다
  assert.equal(acc.isAdminAccount({ ...a, admin: (await again()).admin }), false);
  process.env.ADMIN_PASSWORD = 'company admin 3';
  assert.equal(await key(), undefined);
});

test('관리자 모드: 짧은 번호는 처음 켠 계정 하나만, 5번 틀리면 잠긴다', async () => {
  const again = async (id: string) => (await acc.listAccounts()).find((x) => x.id === id)!;
  const c = await acc.signUp('pin-c@example.com', PW);
  const d = await acc.signUp('pin-d@example.com', PW);
  process.env.ADMIN_PASSWORD = '7777';
  assert.equal(await acc.setAdmin(c.id, '7777'), true);
  await assert.rejects(acc.setAdmin(d.id, '7777'), /이미 다른 계정/);
  assert.equal(acc.isAdminAccount(await again(d.id)), false);
  // 껐다가 다시 켜는 것은 그 계정만 된다
  await acc.setAdmin(c.id, null);
  assert.equal(acc.isAdminAccount(await again(c.id)), false);
  await assert.rejects(acc.setAdmin(d.id, '7777'), /이미 다른 계정/);
  assert.equal(await acc.setAdmin(c.id, '7777'), true);
  // 그 계정이 탈퇴하면 자리가 빈다
  await acc.deleteAccount(c.id);
  assert.equal(await acc.setAdmin(d.id, '7777'), true);
  // 5번 틀리면 맞는 번호를 넣어도 하루 동안 안 된다
  const e = await acc.signUp('pin-e@example.com', PW);
  process.env.ADMIN_PASSWORD = '8888';
  const tries = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => acc.setAdmin(e.id, `000${i}`)));
  assert.equal(tries.filter((t) => t.status === 'fulfilled').length, 5);
  await assert.rejects(acc.setAdmin(e.id, '8888'), /잠겼어요/);
  await acc.deleteAccount(d.id);
  await acc.deleteAccount(e.id);
  delete process.env.ADMIN_PASSWORD;
});

test('저장소: 서로의 자료를 못 보고, 폴더 밖으로도 못 나간다', async () => {
  await acc.asAccount(a, () => store.writeJson('projects/p1.json', { who: 'a' }));
  await acc.asAccount(b, async () => {
    assert.equal(await store.readJson('projects/p1.json', null), null);
    assert.deepEqual(await store.listFiles('projects'), []);
    for (const p of [`../${a.id}/projects/p1.json`, `../../accounts/${a.id}.json`]) await assert.rejects(async () => store.readBinary(p), /잘못된 저장소/);
  });
  await assert.rejects(async () => store.readBinary('projects/p1.json'), /회원 정보 없이/);
  assert.throws(() => ctx.memberKey());
});

test('동시에 돌아도 섞이지 않는다 (자동 발주·SNS 기록)', async () => {
  await Promise.all([acc.asAccount(a, () => auto.saveSettings({ orderTimes: ['09:00'] })), acc.asAccount(b, () => auto.saveSettings({ orderTimes: ['15:00'] }))]);
  assert.deepEqual((await acc.asAccount(a, auto.autoStatus)).settings.orderTimes, ['09:00']);
  assert.deepEqual((await acc.asAccount(b, auto.autoStatus)).settings.orderTimes, ['15:00']);
  await assert.rejects(auto.autoStatus());
  acc.asAccount(a, () => publish.tiktokAuthUrl('http://localhost:3000/api/publish/tiktok/callback'));
  assert.ok(existsSync(path.join(dir, '.data', 'members', a.id, 'social.json')));
  assert.ok(!existsSync(path.join(dir, '.data', 'members', b.id, 'social.json')));
  const seen: (string | null)[] = [];
  await acc.forEachMember(async () => {
    seen.push(ctx.memberId());
    if (ctx.memberId() === a.id) throw new Error('A만 실패');
  });
  assert.equal(seen.length, 3);
});

test('탈퇴하면 그 회원 자료만 지워진다', async () => {
  await acc.asAccount(b, () => store.writeJson('projects/p2.json', { who: 'b' }));
  const token = session.createSession(a.id, a.version);
  await acc.deleteAccount(a.id);
  assert.equal(await acc.openSession(token), null);
  assert.deepEqual(readdirSync(path.join(dir, 'lever', 'members')), [b.id]);
  assert.ok(!existsSync(path.join(dir, '.data', 'members', a.id)));
  assert.deepEqual(await acc.asAccount(b, () => store.listFiles('projects')), ['p2.json']);
});

test('내부망 주소는 대신 받아 주지 않는다', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.18', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1']) assert.equal(isPublicIp(ip), false, ip);
  for (const ip of ['8.8.8.8', '2404:6800:4004:80a::200e']) assert.equal(isPublicIp(ip), true, ip);
  for (const url of ['http://127.0.0.1/a.png', 'http://localhost/a.png', 'http://[::1]/a.png', 'file:///etc/passwd', 'http://2130706433/']) await assert.rejects(fetchPublic(url, 1000), /받을 수 없는/, url);
});
