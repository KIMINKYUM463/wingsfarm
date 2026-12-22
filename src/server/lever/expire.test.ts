import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// 임시 폴더를 저장소로 정한 뒤 불러온다 (진짜 .data는 건드리지 않는다)
const dir = mkdtempSync(path.join(tmpdir(), 'wf-expire-'));
process.env.LEVER_DATA_DIR = dir;
for (const k of ['MEMBERS', 'VERCEL', 'LEVER_STORAGE', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) delete process.env[k];
const store = await import('./store');
const { deletable, purge, sweepExpired } = await import('./expire');
after(() => rmSync(dir, { recursive: true, force: true }));

const has = (p: string) => existsSync(path.join(dir, p));

test('expiresAt: 마지막으로 연 날부터 3일, 디스크 저장이면 안 지움', () => {
  const p = { updatedAt: '2026-12-03T00:00:00.000Z' };
  assert.equal(store.expiresAt(p, true), '2026-12-06T00:00:00.000Z');
  assert.equal(store.expiresAt(p, false), null);
});

test('purge: 내 사진만 지우고, 다른 상세페이지가 쓰는 사진은 남긴다', async () => {
  const asset = (id: string, projectId: string) => ({ id, projectId, path: `assets/${id}.png` });
  await store.writeJson('assets.json', [asset('as-mine', 'p1'), asset('as-shared', 'p1'), asset('as-other', 'p2')]);
  await store.writeJson('projects/p1.json', { id: 'p1', status: 'active', updatedAt: '2020-01-01T00:00:00Z', productImagePaths: ['uploads/product/mine.jpg', 'uploads/product/shared.jpg'] });
  await store.writeJson('projects/p2.json', { id: 'p2', status: 'active', frames: [{ assetId: 'as-shared' }], productImagePaths: ['uploads/product/shared.jpg'] });
  await store.writeJson('project-versions/p1/index.json', []);
  await store.writeJson('drafts/d1.json', { id: 'd1', projectId: 'p1' });
  await store.writeJson('drafts/d2.json', { id: 'd2', projectId: 'p2' });
  const files = ['uploads/product/mine.jpg', 'uploads/product/shared.jpg', 'assets/as-mine.png', 'assets/as-shared.png', 'assets/as-other.png', 'assets/motion-p1-1.mp4', 'projects/p1/thumbnail.webp'];
  for (const f of files) await store.writeData(`files/${f}`, 'x');

  await sweepExpired();
  assert.ok(has('projects/p1.json'), '디스크 저장이면 기한이 지나도 지우지 않는다');

  await purge('p1');
  assert.deepEqual(files.filter((f) => has(`files/${f}`)), ['uploads/product/shared.jpg', 'assets/as-shared.png', 'assets/as-other.png']);
  assert.deepEqual(['projects/p1.json', 'project-versions/p1', 'drafts/d1.json'].filter(has), []);
  assert.deepEqual(['projects/p2.json', 'drafts/d2.json'].filter(has).length, 2);
  assert.deepEqual((await store.readJson<{ id: string }[]>('assets.json', [])).map((a) => a.id), ['as-shared', 'as-other']);

  // 상세페이지가 되기 전 초안: 그 초안의 사진만
  await store.writeJson('drafts/d3.json', { id: 'd3', projectId: null, input: { productImagePaths: ['uploads/product/new.jpg', 'uploads/product/shared.jpg'] } });
  await store.writeData('files/uploads/product/new.jpg', 'x');
  await purge(null, 'd3.json');
  assert.deepEqual(['drafts/d3.json', 'files/uploads/product/new.jpg', 'drafts/d2.json', 'files/uploads/product/shared.jpg'].filter(has), ['drafts/d2.json', 'files/uploads/product/shared.jpg']);
});

test('deletable: 오래된 순, 명부·설정·템플릿과 방금 손댄 것은 빠진다', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const f = (p: string, day: string) => ({ path: p, size: 1, updatedAt: `2026-12-${day}T00:00:00Z` });
  const m = `members/${'a'.repeat(32)}`;
  const files = [
    f(`accounts/${'a'.repeat(32)}.json`, '01'), f('settings.json', '01'), f('templates/index.json', '01'), f('projects/solo.json', '01'),
    f(`${m}/settings.json`, '01'), f(`${m}/assets.json`, '01'), f(`${m}/files/uploads/product/x.jpg`, '01'), f(`${m}/files/shortform/products/사과/product.json`, '01'),
    f(`${m}/projects/p.json`, '05'), f(`${m}/files/shortform/output/사과.mp4`, '03'), f(`${m}/files/shortform/products/사과/uploads/c1.mp4`, '04'), f(`${m}/drafts/busy.json`, '10'), f(`${m}/market-drafts/md.json`, '06'),
  ];
  assert.deepEqual(deletable(files, [f('2026-12-02/a.jpg', '02')], true, now).map((i) => `${i.kind} ${i.path}`), [
    'market 2026-12-02/a.jpg', 'clip files/shortform/output/사과.mp4', 'upload files/shortform/products/사과/uploads/c1.mp4', 'project projects/p.json', 'marketDraft market-drafts/md.json',
  ]);
  assert.deepEqual(deletable(files, [], false, now).map((i) => i.path), ['projects/solo.json']);
});
