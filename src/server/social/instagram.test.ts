import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const cwd = process.cwd();
const dir = mkdtempSync(path.join(tmpdir(), 'wf-ig-'));
const realFetch = globalThis.fetch;
Object.assign(process.env, { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x', TIKTOK_CLIENT_KEY: 'k', TIKTOK_CLIENT_SECRET: 's', TIKTOK_REDIRECT_URI: '', INSTAGRAM_USER_ID: '' });
const { instagramAccount, instagramCarousel, instagramReel } = await import('./instagram.ts');
const { load, publishStatus, tiktokAuthUrl, tiktokFinish, update } = await import('./publish.ts');

type Call = { method: string; url: URL; body: Record<string, string> };
let calls: Call[] = [];
let reply: (c: Call) => [number, object] | undefined;
const jpg = { name: '1.jpg', type: 'image/jpeg', data: Buffer.from('x') };

beforeEach(() => {
  process.chdir(dir);
  calls = [];
  update((s) => {
    delete s.instagram;
    delete s.tiktok;
  });
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const c = { method: init?.method ?? 'GET', url: new URL(url), body: init?.body instanceof URLSearchParams ? Object.fromEntries(init.body) : {} };
    calls.push(c);
    if (c.url.host === 'sb.test') return Response.json({});
    const [status, data] = reply(c) ?? [400, { error: { message: `뜻밖의 호출 ${url}` } }];
    return Response.json(data, { status });
  }) as typeof fetch;
});
after(() => {
  process.chdir(cwd);
  globalThis.fetch = realFetch;
  rmSync(dir, { recursive: true, force: true });
});

let n = 0;
/** 인스타그램 로그인 방식의 정상 답 */
const ig = (c: Call): [number, object] | undefined => {
  const p = c.url.pathname.replace('/v27.0', '');
  if (c.url.host !== 'graph.instagram.com') return;
  if (p === '/me') return [200, { data: [{ user_id: '77', username: 'farm' }] }];
  if (p === '/77/media') return [200, { id: `box${++n}` }];
  if (p === '/77/media_publish') return [200, { id: 'post' }];
  if (p === '/refresh_access_token') return [200, { access_token: 'fresh' }];
  return [200, { status_code: 'FINISHED', permalink: 'https://ig/p' }];
};
const cleaned = () => calls.filter((c) => c.url.host === 'sb.test' && c.method === 'DELETE').length;

describe('인스타그램', () => {
  it('토큰만으로 계정을 알아내고 7일 뒤 늘린다', async () => {
    process.env.INSTAGRAM_ACCESS_TOKEN = 't1';
    reply = ig;
    const t0 = Date.now();
    assert.equal((await instagramAccount(t0)).username, 'farm');
    await instagramAccount(t0 + 6 * 864e5);
    assert.equal(calls.length, 1);
    assert.equal((await instagramAccount(t0 + 8 * 864e5)).token, 'fresh');
  });

  it('페이스북 로그인 토큰이면 페이지에 연결된 계정과 페이지 토큰을 쓴다', async () => {
    process.env.INSTAGRAM_ACCESS_TOKEN = 't2';
    reply = (c) => (c.url.host === 'graph.instagram.com' ? [400, { error: { code: 190 } }] : c.url.pathname.endsWith('/me/accounts') ? [200, { data: [{ access_token: 'p0' }, { access_token: 'page', instagram_business_account: { id: '9', username: 'fb' } }] }] : undefined);
    const a = await instagramAccount();
    assert.deepEqual([a.host, a.token, a.id], ['https://graph.facebook.com', 'page', '9']);
  });

  it('틀린 토큰은 저장하지 않고 한국어로 알려 준다', async () => {
    process.env.INSTAGRAM_ACCESS_TOKEN = 'bad';
    reply = () => [400, { error: { code: 190, message: 'x' } }];
    await assert.rejects(instagramAccount(), /토큰이 만료됐거나 잘못/);
    assert.equal(load().instagram, undefined);
  });

  it('카드뉴스: 순서대로 묶고, AI 표시는 묶음에만, 끝나면 임시 사진을 지운다', async () => {
    process.env.INSTAGRAM_ACCESS_TOKEN = 't1';
    reply = ig;
    n = 0;
    assert.equal((await instagramCarousel([jpg, jpg, jpg], '글', true, 0)).url, 'https://ig/p');
    const made = calls.filter((c) => c.method === 'POST' && c.url.pathname.endsWith('/77/media'));
    assert.equal(made.length, 4);
    assert.ok(made.slice(0, 3).every((c) => c.body.is_carousel_item === 'true' && c.body.image_url.startsWith('https://sb.test/') && !c.body.is_ai_generated));
    assert.deepEqual([made[3].body.media_type, made[3].body.children, made[3].body.is_ai_generated], ['CAROUSEL', 'box1,box2,box3', 'true']);
    assert.equal(cleaned(), 1);
  });

  it('게시 답이 끊겨도 올라갔으면 성공, 처리 실패면 오류로 하고 임시 사진은 지운다', async () => {
    process.env.INSTAGRAM_ACCESS_TOKEN = 't1';
    let published = false;
    reply = (c) => {
      if (c.url.pathname.endsWith('media_publish')) {
        published = true;
        return [500, {}];
      }
      if (c.url.searchParams.get('fields') === 'status_code' && published) return [200, { status_code: 'PUBLISHED' }];
      return ig(c);
    };
    assert.deepEqual(await instagramCarousel([jpg, jpg], '글', false, 0), { url: undefined });
    reply = (c) => (c.url.searchParams.get('fields')?.startsWith('status_code') ? [200, { status_code: 'ERROR', status: '비율' }] : ig(c));
    await assert.rejects(instagramCarousel([jpg, jpg], '글', false, 0), /처리하지 못했어요: 비율/);
    assert.equal(cleaned(), 2);
    await assert.rejects(instagramCarousel([jpg], '글', false, 0), /2~10장/);
    await assert.rejects(instagramCarousel([jpg, jpg], '#a '.repeat(31), false, 0), /30개/);
  });

  it('릴스: 영상 주소로 올리고 AI 표시를 붙인다', async () => {
    process.env.INSTAGRAM_ACCESS_TOKEN = 't1';
    reply = ig;
    await instagramReel(Buffer.from('v'), '글', true, 0);
    const box = calls.find((c) => c.body.media_type === 'REELS')!;
    assert.match(box.body.video_url, /\.mp4$/);
    assert.equal(box.body.is_ai_generated, 'true');
    assert.equal(cleaned(), 1);
  });
});

it('틱톡: 이 PC로 바로 돌아오고, 같은 state에서 나온 PKCE 값이 맞는다', async () => {
  const own = 'http://localhost:3000/api/publish/tiktok/callback';
  const auth = new URL(tiktokAuthUrl(own));
  const state = auth.searchParams.get('state')!;
  assert.equal(auth.searchParams.get('redirect_uri'), own);
  reply = () => [200, { access_token: 'a', refresh_token: 'r', expires_in: 10 }];
  await tiktokFinish(`${own}?code=c&state=${state}`, own);
  const { createHash } = await import('node:crypto');
  assert.equal(createHash('sha256').update(calls[0].body.code_verifier).digest('hex'), auth.searchParams.get('code_challenge'));
  assert.equal(publishStatus().tiktok.connected, true);
  await assert.rejects(tiktokFinish(`${own}?code=c&state=${state}`, own), /처음부터/);
});
