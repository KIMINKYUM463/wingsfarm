import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// 임시 폴더를 저장소로 정한 뒤 불러온다 (진짜 .data는 건드리지 않는다)
const dir = mkdtempSync(path.join(tmpdir(), 'wf-mdraft-'));
process.env.LEVER_DATA_DIR = dir;
for (const k of ['MEMBERS', 'VERCEL', 'LEVER_STORAGE', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) delete process.env[k];
const store = await import('./store');
const { listMarketDrafts, removeMarketDraft, saveMarketDraft, sweepMarketDrafts } = await import('./marketDrafts');
const { runAsMember } = await import('@/server/member/context');
after(() => rmSync(dir, { recursive: true, force: true }));

const photo = async (n: string) => {
  await store.writeData(`files/uploads/product/${n}.jpg`, 'x');
  return `uploads/product/${n}.jpg`;
};
const has = (p: string) => existsSync(path.join(dir, 'files', p));
const status = (s: number) => (e: unknown) => (e as { status?: number }).status === s;

test('임시저장: 다른 PC가 먼저 저장했으면 덮어쓰지 않고, 안 쓰는 사진만 지운다', async () => {
  const [a, b, c] = [await photo('a'), await photo('b'), await photo('c')];
  const first = await saveMarketDraft('draft-0001', { data: { n: 1 }, photos: { main: [a], extra: [b] } });
  await new Promise((r) => setTimeout(r, 5));
  const second = await saveMarketDraft('draft-0001', { data: { n: 2 }, photos: { main: [a], detail: [c] }, baseAt: first.createdAt });
  assert.deepEqual([a, b, c].map(has), [true, false, true]);
  await assert.rejects(saveMarketDraft('draft-0001', { data: { n: 3 }, baseAt: first.createdAt }), status(409));
  await assert.rejects(saveMarketDraft('draft-0002', { data: {}, photos: { main: [b] } }), status(410));
  await saveMarketDraft('draft-0002', { data: { n: 9 }, photos: { main: [a] } });
  await removeMarketDraft('draft-0001');
  assert.deepEqual([a, c].map(has), [true, false], '다른 임시저장이 쓰는 사진은 남는다');
  assert.deepEqual((await listMarketDrafts()).map((d) => d.id), ['draft-0002']);
  await sweepMarketDrafts(second.createdAt + 2 * 86400_000);
  assert.equal((await listMarketDrafts()).length, 1);
  await sweepMarketDrafts(Date.now() + 3 * 86400_000 + 1000);
  assert.equal((await listMarketDrafts()).length, 0);
  assert.equal(has(a), false);
});

test('임시저장: 저장소 밖 경로는 거절', async () => {
  await assert.rejects(async () => saveMarketDraft('../settings', { data: {} }), status(400));
  await assert.rejects(saveMarketDraft('draft-0003', { data: {}, photos: { main: ['uploads/product/../../settings.json'] } }), status(400));
});

test('임시저장: 회원끼리 서로 안 보인다', async () => {
  process.env.MEMBERS = '1';
  try {
    const [m1, m2] = ['a'.repeat(32), 'b'.repeat(32)];
    await runAsMember(m1, {}, () => saveMarketDraft('draft-0004', { data: { n: 1 } }));
    assert.equal((await runAsMember(m1, {}, listMarketDrafts)).length, 1);
    assert.equal((await runAsMember(m2, {}, listMarketDrafts)).length, 0);
  } finally {
    delete process.env.MEMBERS;
  }
});
