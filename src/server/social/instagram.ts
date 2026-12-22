/**
 * 인스타그램 릴스·카드뉴스(여러 장) 올리기.
 * 토큰만 넣으면 어떤 방식인지 스스로 알아낸다:
 *  - 인스타그램 로그인 토큰 → graph.instagram.com (페이스북 페이지 없이). 60일짜리라 7일마다 늘려 .data/social.json 에 둔다.
 *  - 페이스북 로그인 토큰 → graph.facebook.com (페이지에 연결된 인스타 계정).
 * 사진과 인스타그램 로그인 방식의 영상은 공개 주소로만 받아서, Supabase에 잠깐 올렸다가 끝나면 지운다.
 */
import { createHash } from 'node:crypto';
import { env } from '@/server/member/context';
import { tempFiles, type ImageFile } from '../market/images.ts';
import { ApiError, json, load, sleep, update } from './publish.ts';

const IG = 'https://graph.instagram.com';
const FB = 'https://graph.facebook.com';
const V = 'v27.0';
const DAY = 86_400_000;

/** from: 설정에 넣은 값의 지문 — 바뀌면 계정을 다시 알아낸다 */
export type InstagramAccount = { from: string; host: string; token: string; id: string; username: string; at: number; tried?: number };

export const instagramReady = () => !!env('INSTAGRAM_ACCESS_TOKEN')?.trim();

const fingerprint = () => createHash('sha256').update(`${env('INSTAGRAM_ACCESS_TOKEN')?.trim()}|${env('INSTAGRAM_USER_ID')?.trim() ?? ''}`).digest('hex');

type IgRef = { id: string; username?: string };
type Page = { access_token?: string; instagram_business_account?: IgRef };

async function findAccount(given: string, now: number): Promise<InstagramAccount> {
  const from = fingerprint();
  const get = async (url: string) => {
    const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(given)}`, { signal: AbortSignal.timeout(20_000) });
    if (res.status >= 500) throw new Error('인스타그램 서버가 응답하지 않아요. 잠시 뒤 다시 해 주세요');
    return res.ok ? await res.json() : null;
  };
  const me = await get(`${IG}/${V}/me?fields=user_id,username`);
  const mine = me?.data?.[0] ?? me;
  if (mine?.user_id) return { from, host: IG, token: given, id: String(mine.user_id), username: mine.username ?? '', at: now };

  const want = env('INSTAGRAM_USER_ID')?.trim();
  const pages: Page[] = (await get(`${FB}/${V}/me/accounts?limit=100&fields=access_token,instagram_business_account{id,username}`))?.data ?? [];
  const page =
    pages.find((p) => p.instagram_business_account && (!want || p.instagram_business_account.id === want)) ??
    // 페이지 토큰을 바로 넣은 경우
    ((await get(`${FB}/${V}/me?fields=instagram_business_account{id,username}`)) as Page | null);
  const ig = page?.instagram_business_account;
  if (ig) return { from, host: FB, token: page!.access_token || given, id: ig.id, username: ig.username ?? '', at: now };
  if (pages.length) throw new Error('페이스북 페이지에 연결된 인스타그램 비즈니스·크리에이터 계정이 없어요. 인스타 앱에서 프로페셔널 계정으로 바꾸고 페이지에 연결해 주세요');
  throw new Error('인스타그램 토큰이 만료됐거나 잘못됐어요. 토큰을 새로 받아 설정 → 연결 상태에 넣어 주세요');
}

export async function instagramAccount(now = Date.now()): Promise<InstagramAccount> {
  const given = env('INSTAGRAM_ACCESS_TOKEN')?.trim();
  if (!given) throw new Error('인스타그램 토큰이 없어요. 설정 → 연결 상태에서 먼저 넣어 주세요');
  let a = load().instagram;
  if (a?.from !== fingerprint()) a = await findAccount(given, now);
  else if (a.host === IG && now - a.at > 7 * DAY && now - (a.tried ?? 0) > DAY) {
    const res = await fetch(`${IG}/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: a.token })}`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const d = res?.ok ? await res.json() : {};
    a = d.access_token ? { ...a, token: d.access_token, at: now, tried: undefined } : { ...a, tried: now };
  } else return a;
  const next = a;
  update((s) => (s.instagram = next));
  return next;
}

/** 지금 토큰이 살아 있는지 물어보고 계정 이름을 돌려준다 */
export async function instagramMe() {
  const a = await instagramAccount();
  await call(a, a.host === IG ? 'me?fields=user_id' : `${a.id}?fields=username`, '인스타 계정 확인');
  return { username: a.username };
}

/** 1분 러너용: 이미 알아낸 계정의 토큰만 제때 늘린다 */
export const keepInstagramToken = async () => {
  if (instagramReady() && load().instagram?.from === fingerprint()) await instagramAccount();
};

async function call(a: InstagramAccount, path: string, what: string, post?: Record<string, string>) {
  const q = new URLSearchParams({ ...post, access_token: a.token });
  const res = await fetch(`${a.host}/${V}/${path}${post ? '' : `${path.includes('?') ? '&' : '?'}${q}`}`, {
    method: post ? 'POST' : 'GET',
    body: post ? q : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  try {
    return await json(res, what);
  } catch (e) {
    if (!(e instanceof ApiError) || String(e.code) !== '190') throw e;
    update((s) => delete s.instagram);
    throw new Error('인스타그램 토큰이 만료됐거나 잘못됐어요. 토큰을 새로 받아 설정 → 연결 상태에 넣어 주세요');
  }
}

async function ready(a: InstagramAccount, id: string, tries: number, gap: number) {
  for (let i = 0; i < tries; i++) {
    const st = await call(a, `${id}?fields=status_code,status`, '인스타 처리 확인');
    if (st.status_code === 'FINISHED' || st.status_code === 'PUBLISHED') return;
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error(`인스타가 처리하지 못했어요: ${st.status || st.status_code}`);
    await sleep(gap);
  }
  throw new Error('인스타 처리가 너무 오래 걸려요. 아직 게시되지 않았으니 잠시 뒤 다시 올려 주세요');
}

async function publish(a: InstagramAccount, box: string) {
  let id = '';
  try {
    id = String((await call(a, `${a.id}/media_publish`, '인스타 게시', { creation_id: box })).id);
  } catch (e) {
    // 답을 못 받았어도 실제로는 올라갔을 수 있다 — 확인해서 두 번 올리지 않게 한다
    const st = await call(a, `${box}?fields=status_code`, '인스타 게시 확인').catch(() => null);
    if (st?.status_code !== 'PUBLISHED') {
      if (st) throw e;
      throw new Error('인스타의 답을 받지 못했어요. 올라갔을 수 있으니 인스타 앱에서 먼저 확인해 주세요');
    }
  }
  const link = id ? await call(a, `${id}?fields=permalink`, '인스타 주소 확인').catch(() => ({})) : {};
  return link.permalink as string | undefined;
}

export async function instagramReel(video: Buffer, caption: string, ai: boolean, gap = 15_000) {
  const a = await instagramAccount();
  const common = { media_type: 'REELS', caption: [...caption].slice(0, 2200).join(''), share_to_feed: 'true', ...(ai ? { is_ai_generated: 'true' } : {}) };
  if (a.host === FB) {
    const box = await call(a, `${a.id}/media`, '인스타 업로드 준비', { ...common, upload_type: 'resumable' });
    const up = await json(
      await fetch(box.uri || `https://rupload.facebook.com/ig-api-upload/${V}/${box.id}`, {
        method: 'POST',
        headers: { Authorization: `OAuth ${a.token}`, offset: '0', file_size: String(video.length) },
        body: new Uint8Array(video),
      }),
      '인스타 영상 전송',
    );
    if (up.success === false) throw new Error('인스타 영상 전송 실패');
    await ready(a, box.id, 40, gap);
    return publish(a, box.id);
  }
  const temp = await tempFiles([{ name: 'reel.mp4', data: video, type: 'video/mp4' }]);
  try {
    const box = await call(a, `${a.id}/media`, '인스타 업로드 준비', { ...common, video_url: temp.urls[0] });
    await ready(a, box.id, 40, gap);
    return await publish(a, box.id);
  } finally {
    await temp.remove().catch(() => {});
  }
}

/** 카드뉴스: JPG 2~10장을 한 게시물로 */
export async function instagramCarousel(files: ImageFile[], caption: string, ai: boolean, gap = 3_000) {
  if (files.length < 2 || files.length > 10) throw new Error('카드뉴스는 2~10장이어야 해요');
  if (files.some((f) => f.type !== 'image/jpeg' || f.data.length > 8 * 1024 * 1024)) throw new Error('사진은 8MB 이하 JPG만 올릴 수 있어요');
  if ([...caption].length > 2200) throw new Error('글은 2,200자까지예요');
  if ((caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > 30) throw new Error('해시태그는 30개까지예요');
  const a = await instagramAccount();
  const temp = await tempFiles(files);
  try {
    const children = await Promise.all(temp.urls.map(async (image_url) => String((await call(a, `${a.id}/media`, '인스타 사진 준비', { image_url, is_carousel_item: 'true' })).id)));
    await Promise.all(children.map((id) => ready(a, id, 40, gap)));
    const box = await call(a, `${a.id}/media`, '인스타 게시물 준비', { media_type: 'CAROUSEL', children: children.join(','), caption, ...(ai ? { is_ai_generated: 'true' } : {}) });
    await ready(a, box.id, 40, gap);
    return { url: await publish(a, box.id) };
  } finally {
    await temp.remove().catch(() => {});
  }
}
