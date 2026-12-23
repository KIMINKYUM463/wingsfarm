/** 배포 사이트에서 회사(운영자) 키가 남에게 쓰이지 않는지 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENV_GROUPS, MEMBER_ENV_KEYS } from '@/lib/envFile';

const OTHERS = ['FIGMA_ACCESS_TOKEN', 'GOOGLE_API_KEY', 'FAL_KEY', 'REPLICATE_API_KEY', 'REPLICATE_TOKEN', 'INSTAGRAM_USER_ID'];
const ALL = [...MEMBER_ENV_KEYS, ...OTHERS];
for (const k of ALL) process.env[k] = 'company-key';
for (const k of ENV_GROUPS.supabase) delete process.env[k];

const { env, runAsMember } = await import('./context');
const { openaiClient } = await import('@/lib/server/openai');
const { getGeminiApiKey, getFigmaConfig } = await import('@/server/lever/settings');
const { geminiApiKey } = await import('@/server/shortform/geminiTts');
const { replicateToken } = await import('@/server/shortform/aiScene');

async function nothingWorks() {
  for (const k of ALL) assert.equal(env(k), undefined, k);
  assert.equal(openaiClient(), null);
  assert.equal(await getGeminiApiKey(), null);
  assert.ok(!geminiApiKey());
  assert.ok(!replicateToken());
}

test('배포 사이트 + 회원 방식 꺼짐: 회사 키를 아무도 못 쓴다', async () => {
  process.env.VERCEL = '1';
  delete process.env.MEMBERS;
  await nothingWorks();
  assert.ok(!(await getFigmaConfig()).token);
});

test('배포 사이트 + 회원 방식: 키를 안 넣은 회원도 회사 키를 못 쓴다', async () => {
  process.env.VERCEL = '1';
  process.env.MEMBERS = '1';
  await runAsMember('nokeys', {}, nothingWorks);
  runAsMember('own', { OPENAI_API_KEY: 'mine' }, () => assert.equal(env('OPENAI_API_KEY'), 'mine'));
});

test('내 PC에서 혼자 쓰기: 서버 키가 그대로 쓰인다', () => {
  delete process.env.VERCEL;
  delete process.env.MEMBERS;
  assert.equal(env('OPENAI_API_KEY'), 'company-key');
});
