/**
 * 내 API 키의 "연결 확인": 넣은 키로 각 서비스에 가볍게(무료·읽기만) 물어본다.
 * 성공하면 보여 줄 한 줄을 돌려주고, 안 되면 이유를 담아 던진다. 키 값은 절대 내보내지 않는다.
 */
import { env } from '@/server/member/context';
import { isPublicSupabaseKey, PUBLIC_SUPABASE_KEY_MESSAGE, type ENV_GROUPS } from '@/lib/envFile';
import { checkFarmMapKey } from '@/lib/server/farmMap';
import { getKamisPrices } from '@/lib/server/kamis';
import { completedWeeksRange, datalabKeywords, errorMessage, NaverApiError, openApiCredentials, adAccountCredentials, searchAdCampaigns } from '@/lib/server/naver';
import { OPENAI_MODEL } from '@/lib/server/openai';
import { isValidGeminiKey } from './lever/gemini';
import { supabaseConfig } from './lever/supabaseStorage';
import { coupangCheck } from './market/coupang';
import { turnupStatus } from './b2b/run';
import { accessToken as naverCommerceToken } from './market/naver';
import { instagramMe } from './social/instagram';
import { load } from './social/publish';
import { threadsMe } from './social/threads';

type Group = keyof typeof ENV_GROUPS;

const key = (name: string) => env(name)?.trim() ?? '';
const WRONG = '키가 올바르지 않아요. 다시 복사해서 넣어 주세요';

/** 401·403이면 키 문제, 그 밖은 서비스가 준 말 그대로 */
async function get(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  if (res.ok) return res.json().catch(() => ({}));
  const text = await res.text();
  if (res.status === 401 || /api key/i.test(text) && res.status === 400) throw new Error(WRONG);
  let why = text;
  try {
    const d = JSON.parse(text);
    why = d.error?.message ?? d.message ?? d.detail ?? text;
  } catch {}
  why = why.slice(0, 200);
  throw new Error(res.status === 429 ? '사용 한도를 넘었어요. 잠시 뒤 다시 확인해 주세요' : `${res.status} ${why}`);
}

/** OAuth 앱 키: 토큰 창구에 물어서 '모르는 앱'이라고 하는지만 본다 */
async function oauthClient(url: string, body: Record<string, string>) {
  const res = await fetch(url, {
    method: 'POST',
    // 틱톡은 charset이 붙은 형식을 거절한다
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(20_000),
  });
  const d = (await res.json().catch(() => ({}))) as { error?: string; error_description?: string };
  if (d.error === 'invalid_client' || d.error === 'unauthorized_client') throw new Error('클라이언트 키·시크릿이 올바르지 않아요. 다시 복사해서 넣어 주세요');
  if (res.status >= 500) throw new Error('서버가 응답하지 않아요. 잠시 뒤 다시 확인해 주세요');
  return d;
}

const naver = async <T>(run: () => Promise<T>) => {
  try {
    return await run();
  } catch (err) {
    throw err instanceof NaverApiError ? new Error(errorMessage(err)) : err;
  }
};

const CHECKS: Partial<Record<Group, () => Promise<string>>> = {
  openai: async () => {
    const headers = { Authorization: `Bearer ${key('OPENAI_API_KEY')}` };
    await get('https://api.openai.com/v1/models', headers);
    await get(`https://api.openai.com/v1/models/${encodeURIComponent(OPENAI_MODEL)}`, headers).catch(() => {
      throw new Error(`키는 맞지만 이 계정은 ${OPENAI_MODEL} 모델을 쓸 수 없어요`);
    });
    return '키 정상 (남은 요금은 OpenAI에서만 볼 수 있어요)';
  },
  naverDatalab: async () => {
    await naver(() => datalabKeywords(openApiCredentials()!, completedWeeksRange(new Date(), 2), 'week', [{ name: '사과', query: '사과' }]));
    return '연결 정상';
  },
  naverAd: async () => {
    // 캠페인 목록은 광고 계정 정보라 공용 키로는 안 본다
    const creds = adAccountCredentials();
    if (!creds) throw new Error('검색광고는 운영자 키를 같이 쓰고 있어요.');
    const list = await naver(() => searchAdCampaigns(creds));
    return `연결 정상 · 파워링크 캠페인 ${list.length}개`;
  },
  kamis: async () => {
    const r = await getKamisPrices(true);
    if (r.error) throw new Error(r.error);
    return `시세 ${r.items.length}건을 받았어요`;
  },
  farmMap: checkFarmMapKey,
  pexels: async () => {
    await get('https://api.pexels.com/v1/curated?per_page=1', { Authorization: key('PEXELS_API_KEY') });
    return 'Pexels 정상';
  },
  pixabay: async () => {
    await get(`https://pixabay.com/api/?${new URLSearchParams({ key: key('PIXABAY_API_KEY'), q: 'apple', per_page: '3' })}`);
    return 'Pixabay 정상';
  },
  coupangWing: coupangCheck,
  turnup: async () => {
    const s = await turnupStatus();
    return s.configured ? `연결 정상 · ${s.user} · 예치금 ${s.deposit.toLocaleString('ko-KR')}원` : '아이디·비밀번호를 넣어 주세요';
  },
  coupangProduct: async () => '윙 로그인 아이디 입력됨 (맞는지는 등록할 때 확인돼요)',
  naverCommerce: async () => {
    await naverCommerceToken(true);
    return '연결 정상';
  },
  supabase: async () => {
    const cfg = supabaseConfig()!;
    if (isPublicSupabaseKey(cfg.key)) throw new Error(PUBLIC_SUPABASE_KEY_MESSAGE);
    await get(`${cfg.url}/storage/v1/bucket`, { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` });
    return '연결 정상';
  },
  replicate: async () => {
    await get('https://api.replicate.com/v1/account', { Authorization: `Bearer ${key('REPLICATE_API_TOKEN')}` });
    return '키 정상 (남은 요금은 Replicate에서만 볼 수 있어요)';
  },
  gemini: async () => {
    if (!(await isValidGeminiKey(key('GEMINI_API_KEY')))) throw new Error(WRONG);
    return '연결 정상';
  },
  youtubeSearch: async () => {
    await get(`https://www.googleapis.com/youtube/v3/videoCategories?${new URLSearchParams({ part: 'snippet', regionCode: 'KR', key: key('YOUTUBE_API_KEY') })}`);
    return '연결 정상';
  },
  youtubeUpload: async () => {
    await oauthClient('https://oauth2.googleapis.com/token', {
      grant_type: 'authorization_code',
      code: 'check',
      client_id: key('YOUTUBE_CLIENT_ID'),
      client_secret: key('YOUTUBE_CLIENT_SECRET'),
      redirect_uri: 'http://localhost:3000/api/publish/youtube/callback',
    });
    return load().youtube ? '키 정상 · 유튜브 계정 연결됨' : '키 정상 · 이제 숏폼 Studio에서 ‘구글 계정 연결’을 눌러 주세요';
  },
  tiktok: async () => {
    const d = await oauthClient('https://open.tiktokapis.com/v2/oauth/token/', { grant_type: 'client_credentials', client_key: key('TIKTOK_CLIENT_KEY'), client_secret: key('TIKTOK_CLIENT_SECRET') });
    if (d.error) throw new Error(d.error_description || d.error);
    return load().tiktok ? '키 정상 · 틱톡 계정 연결됨' : '키 정상 · 이제 숏폼 Studio에서 ‘틱톡 계정 연결’을 눌러 주세요';
  },
  instagram: async () => {
    const { username } = await instagramMe();
    if (!supabaseConfig()) throw new Error(`@${username} 계정은 맞지만, 사진을 올리려면 이미지 저장소(Supabase)도 필요해요`);
    return `연결 정상 · @${username}`;
  },
  threads: async () => `연결 정상 · @${(await threadsMe()).username}`,
};

export async function checkKey(group: Group): Promise<{ ok: boolean; message: string }> {
  const check = CHECKS[group];
  if (!check) return { ok: false, message: '확인할 수 없는 항목이에요' };
  try {
    return { ok: true, message: await check() };
  } catch (err) {
    const timeout = err instanceof Error && err.name === 'TimeoutError';
    const offline = err instanceof TypeError;
    return { ok: false, message: timeout ? '응답이 너무 늦어요. 잠시 뒤 다시 확인해 주세요' : offline ? '서버에 연결하지 못했어요. 인터넷 연결(또는 입력한 주소)을 확인해 주세요' : err instanceof Error ? err.message : String(err) };
  }
}
