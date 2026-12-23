/** 운영 사이트처럼 Supabase에 저장할 때도 상품이 저장·조회되는지 (폴더는 id가 null로 온다) */
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.VERCEL = '1';
process.env.SUPABASE_URL = 'https://fake.supabase.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
delete process.env.MEMBERS;
delete process.env.SUPABASE_BUCKET;

const files = new Map<string, Buffer>();
globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
  const p = decodeURIComponent(new URL(input).pathname).replace('/storage/v1/object/', '');
  if (p === 'list/detail-page') {
    const { prefix } = JSON.parse(String(init.body)) as { prefix: string };
    const seen = new Map<string, string | null>();
    for (const key of files.keys()) {
      if (!key.startsWith(`${prefix}/`)) continue;
      const [name, ...rest] = key.slice(prefix.length + 1).split('/');
      seen.set(name, rest.length ? null : 'id');
    }
    return Response.json([...seen].map(([name, id]) => ({ name, id })));
  }
  if (p.startsWith('authenticated/')) {
    const data = files.get(p.replace('authenticated/detail-page/', ''));
    return data ? new Response(new Uint8Array(data)) : Response.json({ statusCode: '404' }, { status: 400 });
  }
  files.set(p.replace('detail-page/', ''), Buffer.from(init.body as Uint8Array));
  return Response.json({});
}) as typeof fetch;

const store = await import('./webStore');
const photo = `data:image/jpeg;base64,${Buffer.from('jpg').toString('base64')}`;

test('Supabase: 상품을 저장하면 바로 읽히고 목록에도 나온다', async () => {
  const saved = await store.upsertWebProduct({ name: '샤인머스켓', origin: '제주', memo: '껍질째 먹을 수 있어요', photo });
  assert.equal(saved.folder, '샤인머스켓');
  assert.equal(saved.origin, '제주');
  assert.ok(saved.photo);
  assert.deepEqual((await store.listWebProducts()).map((p) => p.name), ['샤인머스켓']);

  // 사진 없이 다시 저장하면 저장된 사진을 그대로 쓴다
  const again = await store.upsertWebProduct({ name: '샤인머스켓', price: '19900' });
  assert.equal(again.price, '19900');
  assert.equal(again.photos, 1);
});

test('없는 상품·잘못된 이름은 null', async () => {
  for (const name of ['없는상품', '', '..', 'a/b']) assert.equal(await store.readWebProduct(name), null);
});
