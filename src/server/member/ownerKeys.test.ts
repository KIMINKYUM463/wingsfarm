/** 배포 사이트에서 회사(운영자) 키 중 무엇이 열리고 무엇이 막히는지 */
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { ENV_GROUPS, MEMBER_ENV_KEYS, SHARED_GROUPS } from '@/lib/envFile';

const OTHERS = ['FIGMA_ACCESS_TOKEN', 'GOOGLE_API_KEY', 'FAL_KEY', 'REPLICATE_API_KEY', 'REPLICATE_TOKEN', 'INSTAGRAM_USER_ID'];
const ALL = [...MEMBER_ENV_KEYS, ...OTHERS];
const keysIn = (groups: readonly (keyof typeof ENV_GROUPS)[]) => new Set<string>(groups.flatMap((g) => ENV_GROUPS[g]));
for (const k of ENV_GROUPS.supabase) delete process.env[k];

const { env, ownEnv, runAsMember, runAsSystem, sharedReady } = await import('./context');
const { openaiClient } = await import('@/lib/server/openai');
const { adAccountCredentials, openApiCredentials, searchAdCredentials } = await import('@/lib/server/naver');
const { getGeminiApiKey, getFigmaConfig } = await import('@/server/lever/settings');
const { geminiApiKey } = await import('@/server/shortform/geminiTts');
const { replicateToken } = await import('@/server/shortform/aiScene');

beforeEach(() => {
  for (const k of ALL) process.env[k] = 'company-key';
  process.env.VERCEL = '1';
  process.env.MEMBERS = '1';
});

async function onlyOpen(open: Set<string>) {
  for (const k of ALL) assert.equal(env(k), open.has(k) ? 'company-key' : undefined, k);
  assert.equal(openaiClient(), null);
  assert.equal(await getGeminiApiKey(), null);
  assert.ok(!geminiApiKey());
  assert.ok(!replicateToken());
}

test('회원 방식 꺼짐: 공용 키만 열리고 네이버·쿠팡·스토어·유튜브·SNS·AI 키는 막힌다', async () => {
  delete process.env.MEMBERS;
  await onlyOpen(keysIn(SHARED_GROUPS));
  assert.ok(!(await getFigmaConfig()).token);
});

test('회원 방식: 공용 키만 같이 쓰고 네이버·쿠팡·스토어·유튜브·Pixabay·SNS·AI는 자기 키가 있어야 한다', async () => {
  await runAsMember('nokeys', {}, () => onlyOpen(keysIn(SHARED_GROUPS)));
  assert.deepEqual(sharedReady(), [...SHARED_GROUPS]);
  // 로그인 정보가 없으면 공용 키도 주지 않는다
  for (const k of ALL) assert.equal(env(k), undefined);
  runAsSystem(() => assert.equal(env('KAMIS_CERT_KEY'), undefined));
});

test('공용 키 값은 회원에게 보이지 않고, 회사 광고 계정도 못 만진다', () => {
  runAsMember('nokeys', {}, () => {
    for (const k of ALL) assert.equal(ownEnv(k), undefined, k);
    assert.equal(searchAdCredentials()?.apiKey, 'company-key', '검색광고 조회는 공용 키');
    assert.equal(adAccountCredentials(), null, '광고 등록은 공용 키로 못 한다');
    assert.deepEqual(openApiCredentials(), { id: 'company-key', secret: 'company-key' }, '데이터랩은 공용 키');
  });
  runAsMember('ownlab', { NAVER_CLIENT_ID: 'i', NAVER_CLIENT_SECRET: 's' }, () => assert.deepEqual(openApiCredentials(), { id: 'i', secret: 's' }, '자기 데이터랩 키가 먼저'));
});

test('자기 키를 다 넣으면 자기 것, 일부만 넣으면 회사 키와 섞지 않는다', () => {
  runAsMember('part', { KAMIS_CERT_KEY: 'mine' }, () => assert.deepEqual([env('KAMIS_CERT_KEY'), env('KAMIS_CERT_ID')], ['company-key', 'company-key']));
  runAsMember('part2', { NAVER_AD_API_KEY: 'mine' }, () => assert.equal(searchAdCredentials()?.apiKey, 'company-key', '일부만 넣으면 섞지 않고 공용 키'));
  runAsMember('own', { NAVER_AD_API_KEY: 'a', NAVER_AD_SECRET_KEY: 'b', NAVER_AD_CUSTOMER_ID: 'c', OPENAI_API_KEY: 'mine' }, () => {
    assert.deepEqual(searchAdCredentials(), { apiKey: 'a', secretKey: 'b', customerId: 'c' });
    assert.deepEqual(adAccountCredentials(), { apiKey: 'a', secretKey: 'b', customerId: 'c' }, '자기 키면 광고 등록 가능');
    assert.equal(env('OPENAI_API_KEY'), 'mine');
  });
});

test('관리자: 회사 키를 전부 쓰고, 직접 넣은 묶음은 자기 것을 쓴다', async () => {
  await runAsMember('boss', {}, async () => {
    for (const k of ALL) assert.equal(env(k), 'company-key', k);
    for (const k of ALL) assert.equal(ownEnv(k), undefined, k); // 화면·메모장에는 회사 키가 안 나간다
    assert.equal(openaiClient()?.apiKey, 'company-key');
    assert.equal(await getGeminiApiKey(), 'company-key');
    // 서버 비밀값은 관리자도 이 길로 읽지 못한다
    for (const k of ['APP_SECRET', 'APP_PASSWORD', 'ADMIN_PASSWORD', 'SUPABASE_SERVICE_ROLE_KEY']) {
      process.env[k] = 'server-secret';
      assert.equal(env(k), undefined, k);
      delete process.env[k];
    }
  }, true);
  const wing = { COUPANG_VENDOR_ID: 'v', COUPANG_ACCESS_KEY: 'a', COUPANG_SECRET_KEY: 's' };
  runAsMember('boss', { ...wing, INSTAGRAM_ACCESS_TOKEN: 'mine', NAVER_AD_API_KEY: 'part' }, () => {
    assert.equal(env('COUPANG_VENDOR_ID'), 'v');
    assert.equal(env('COUPANG_WING_USER_ID'), undefined); // 내 쿠팡 키에 회사 아이디가 섞이지 않는다
    assert.equal(env('INSTAGRAM_USER_ID'), undefined);
    assert.equal(searchAdCredentials()?.apiKey, 'company-key');
  }, true);
});

test('서버에 공용 키가 없으면 회원이 직접 넣는다', () => {
  delete process.env.KAMIS_CERT_KEY;
  assert.ok(!sharedReady().includes('kamis'));
  runAsMember('own', { KAMIS_CERT_KEY: 'k', KAMIS_CERT_ID: 'i' }, () => assert.equal(env('KAMIS_CERT_KEY'), 'k'));
});

test('내 PC에서 혼자 쓰기: 서버 키가 그대로 쓰이고 화면에서도 빠지지 않는다', () => {
  delete process.env.VERCEL;
  delete process.env.MEMBERS;
  for (const k of ALL) assert.equal(env(k), 'company-key');
  assert.deepEqual(sharedReady(), []);
});
