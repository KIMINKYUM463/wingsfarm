import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LOCK_STALE_MS, remoteStore, unavailableStore } from './store.ts';

/** 버킷 흉내: 같은 이름이 있으면 create가 실패한다 */
function fakeBucket() {
  const files = new Map<string, string>();
  return {
    files,
    read: async (k: string) => (files.has(k) ? Buffer.from(files.get(k)!) : null),
    write: async (k: string, v: string | Buffer) => void files.set(k, String(v)),
    create: async (k: string, v: string) => !files.has(k) && !!files.set(k, v),
    remove: async (k: string) => void files.delete(k),
  };
}

describe('자동 발주 Vercel 저장소', () => {
  it('기록을 버킷에 쓰고 다시 읽는다', async () => {
    const store = remoteStore(fakeBucket());
    assert.equal(await store.read(), null);
    await store.write('{"a":1}');
    assert.equal(await store.read(), '{"a":1}');
  });

  it('서버가 둘이어도 한 번에 한 작업만 잠금을 얻고, 풀면 다음이 얻는다', async () => {
    const bucket = fakeBucket();
    const [a, b] = await Promise.all([remoteStore(bucket).lock!(), remoteStore(bucket).lock!()]);
    assert.equal([a, b].filter(Boolean).length, 1);
    await (a ?? b)!();
    assert.ok(await remoteStore(bucket).lock!());
  });

  it('중간에 죽은 작업의 잠금은 시간이 지나면 넘겨받는다', async () => {
    const bucket = fakeBucket();
    let now = 1_000_000;
    const store = remoteStore(bucket, () => now);
    assert.ok(await store.lock!());
    now += LOCK_STALE_MS - 1;
    assert.equal(await store.lock!(), null);
    now += 1;
    assert.ok(await store.lock!());
  });

  it('Supabase가 없으면 저장할 때 안내한다', () => {
    assert.equal(unavailableStore.read(), null);
    assert.throws(() => unavailableStore.write('{}'), /Supabase/);
  });
});
