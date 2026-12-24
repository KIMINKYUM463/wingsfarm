/**
 * 숏폼 완성 영상 → 유튜브 쇼츠·인스타 릴스·틱톡 업로드.
 * 모든 업로드는 대기열 항목이다: "지금 올리기"는 시각이 지금인 예약.
 * 대기열·로그인 토큰은 .data/social.json (gitignore) 에 두고, 1분마다 도는 러너가 처리한다
 * (src/instrumentation.ts 에서 시작). PC·서버가 꺼져 있으면 켜진 뒤 바로 올린다.
 */
import { forEachMember } from '@/server/member/accounts';
import { dataDir, env, memberKey, memberPrefix, membersOn } from '@/server/member/context';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { shortformRoots } from '../shortform/paths.ts';
import { type InstagramAccount, instagramReady, instagramReel, keepInstagramToken } from './instagram.ts';
import { threadsReady, threadsToken } from './threads.ts';

export type Platform = 'youtube' | 'instagram' | 'tiktok';
export const PLATFORMS: Platform[] = ['youtube', 'instagram', 'tiktok'];

export type QueueItem = {
  id: string;
  platform: Platform;
  file: string; // /api/shortform/media/output/... (화면에서 쓰는 주소 그대로)
  title: string;
  caption: string;
  ai: boolean; // AI 생성 장면 포함 → 플랫폼 'AI 생성' 표시
  at: string; // 올릴 시각 (ISO)
  publishAt?: string; // 유튜브 예약 공개 시각 (유튜브가 직접 공개)
  status: 'waiting' | 'running' | 'done' | 'error';
  url?: string;
  message?: string;
  created: string;
};

type Store = {
  youtube?: { refresh_token: string };
  tiktok?: { access_token: string; refresh_token: string; expires_at: number; open_id?: string };
  /** from: 설정에 넣은 토큰의 지문 — 바뀌면 새로 받는다 */
  threads?: { from: string; token: string; at: number; tried?: number };
  instagram?: InstagramAccount;
  oauthState?: Record<string, number>;
  queue: QueueItem[];
};

const socialFile = () => path.join(dataDir(), 'social.json');

export function load(): Store {
  try {
    return { queue: [], ...JSON.parse(readFileSync(socialFile(), 'utf8')) };
  } catch {
    return { queue: [] };
  }
}
function save(s: Store) {
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(socialFile(), JSON.stringify(s, null, 2));
}
export function update(fn: (s: Store) => void) {
  const s = load();
  fn(s);
  save(s);
  return s;
}

/* ---------- 화면에 보여 줄 연결 상태 (토큰은 절대 내보내지 않는다) ---------- */
export function publishStatus() {
  const s = load();
  return {
    youtube: { ready: !!(env('YOUTUBE_CLIENT_ID') && env('YOUTUBE_CLIENT_SECRET')), connected: !!s.youtube },
    instagram: { ready: instagramReady(), connected: instagramReady() },
    tiktok: { ready: !!(env('TIKTOK_CLIENT_KEY') && env('TIKTOK_CLIENT_SECRET')), connected: !!s.tiktok, paste: tiktokPaste() },
    queue: s.queue.slice(-50).reverse(),
  };
}

export function disconnect(p: 'youtube' | 'tiktok') {
  update((s) => delete s[p]);
}

/* ---------- 파일 ---------- */
/** 완성 영상이 놓이는 곳: 파이썬 스튜디오(shortform/output)와 웹 렌더(저장소 files/shortform/output) */
const VIDEO_ROOTS = (): [string, string][] => [
  // 파이썬 스튜디오 폴더는 회원 구분이 없어 혼자 쓰기에서만
  ...(membersOn() ? [] : [['/api/shortform/media/output/', shortformRoots().output] as [string, string]]),
  [
    '/api/lever/storage/shortform/output/',
    path.join(process.env.LEVER_DATA_DIR || path.join(process.cwd(), '.data', 'detail-page'), memberPrefix(), 'files', 'shortform', 'output'),
  ],
];
export function resolveVideo(file: string) {
  const root = VIDEO_ROOTS().find(([prefix]) => file.startsWith(prefix));
  if (!root) return null;
  const base = path.resolve(root[1]);
  const rel = file.slice(root[0].length).split('?')[0].split('/').map(decodeURIComponent);
  const target = path.resolve(base, ...rel);
  if (!target.startsWith(base + path.sep) || path.extname(target).toLowerCase() !== '.mp4') return null;
  return existsSync(target) && statSync(target).isFile() ? target : null;
}

/* ---------- OAuth ---------- */
function newState() {
  const st = randomBytes(16).toString('hex');
  update((s) => {
    const now = Date.now();
    s.oauthState = Object.fromEntries(Object.entries(s.oauthState ?? {}).filter(([, t]) => now - t < 3_600_000));
    s.oauthState[st] = now;
  });
  return st;
}
function consumeState(st: string | null) {
  let ok = false;
  update((s) => {
    if (st && s.oauthState?.[st]) {
      ok = true;
      delete s.oauthState[st];
    }
  });
  if (!ok) throw new Error('로그인 요청이 오래됐거나 올바르지 않아요. 연결을 처음부터 다시 눌러 주세요');
}

/** code: 플랫폼이 준 오류 코드 */
export class ApiError extends Error {
  code?: string | number;
  constructor(message: string, code?: string | number) {
    super(message);
    this.code = code;
  }
}

export async function json(res: Response, what: string) {
  const d = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = d?.error?.message || d?.error_description || d?.error?.code || d?.error || res.statusText;
    throw new ApiError(`${what} 실패: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`, typeof d?.error === 'string' ? d.error : d?.error?.code);
  }
  return d;
}

export function youtubeAuthUrl(redirectUri: string) {
  const q = new URLSearchParams({
    client_id: env('YOUTUBE_CLIENT_ID') ?? '',
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/youtube.upload',
    access_type: 'offline',
    prompt: 'consent',
    state: newState(),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function youtubeFinish(code: string, state: string | null, redirectUri: string) {
  consumeState(state);
  const d = await json(
    await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        code,
        client_id: env('YOUTUBE_CLIENT_ID') ?? '',
        client_secret: env('YOUTUBE_CLIENT_SECRET') ?? '',
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    }),
    '유튜브 로그인',
  );
  if (!d.refresh_token) throw new Error('유튜브가 장기 로그인 키를 주지 않았어요. 구글 계정 보안 → 타사 앱 연결에서 이 앱을 지운 뒤 다시 연결해 주세요');
  update((s) => (s.youtube = { refresh_token: d.refresh_token }));
}

/** 로그인이 만료·취소됐으면 연결을 지워 '계정 연결' 버튼이 다시 나오게 한다 */
function expired(p: 'youtube' | 'tiktok', e: unknown, message: string): never {
  if (!(e instanceof ApiError) || e.code !== 'invalid_grant') throw e;
  disconnect(p);
  throw new Error(message);
}

async function youtubeToken() {
  const rt = load().youtube?.refresh_token;
  if (!rt) throw new Error('유튜브 계정이 연결돼 있지 않아요');
  const d = await json(
    await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        refresh_token: rt,
        client_id: env('YOUTUBE_CLIENT_ID') ?? '',
        client_secret: env('YOUTUBE_CLIENT_SECRET') ?? '',
        grant_type: 'refresh_token',
      }),
    }),
    '유튜브 로그인 갱신',
  ).catch((e) => expired('youtube', e, '유튜브 로그인이 만료됐어요. ‘구글 계정 연결’을 다시 눌러 주세요 (구글 앱이 ‘테스트’ 상태면 7일마다 풀려요 → ‘프로덕션’으로 바꾸면 계속 유지돼요)'));
  return d.access_token as string;
}

/** 직접 정한 https 주소가 있으면 그 주소(붙여넣기 방식), 없으면 윙스팜으로 바로 돌아온다 */
export const tiktokPaste = () => !!env('TIKTOK_REDIRECT_URI')?.trim();
const tiktokRedirect = (own: string) => env('TIKTOK_REDIRECT_URI')?.trim() || own;

/** 이 PC 주소(http://localhost)로 돌아오는 방식은 PKCE가 필요하다. state와 비밀 키로 만들어 따로 저장하지 않는다 */
const tiktokVerifier = (state: string) => createHash('sha256').update(`${state}|${env('TIKTOK_CLIENT_SECRET')}`).digest('hex');

export function tiktokAuthUrl(own: string) {
  const state = newState();
  const redirect = tiktokRedirect(own);
  const q = new URLSearchParams({
    client_key: env('TIKTOK_CLIENT_KEY') ?? '',
    scope: 'user.info.basic,video.publish',
    response_type: 'code',
    redirect_uri: redirect,
    state,
    // 틱톡은 표준과 달리 base64가 아니라 hex 로 받는다
    ...(redirect.startsWith('http://') ? { code_challenge: createHash('sha256').update(tiktokVerifier(state)).digest('hex'), code_challenge_method: 'S256' } : {}),
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
}

/** returned: 로그인 뒤 돌아온 주소 (자동이면 요청 주소, 붙여넣기면 사용자가 넣은 주소) */
export async function tiktokFinish(returned: string, own: string) {
  let u: URL;
  try {
    u = new URL(returned.trim());
  } catch {
    throw new Error('주소 전체를 붙여 넣어 주세요 (https://로 시작)');
  }
  const code = u.searchParams.get('code');
  if (!code) throw new Error(u.searchParams.get('error_description') || '주소에 code가 없어요. 틱톡 로그인 후 주소창 주소를 그대로 붙여 넣어 주세요');
  const state = u.searchParams.get('state');
  consumeState(state);
  const redirect = tiktokRedirect(own);
  await tiktokTokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirect, ...(redirect.startsWith('http://') ? { code_verifier: tiktokVerifier(state!) } : {}) });
}

async function tiktokTokenRequest(params: Record<string, string>) {
  const d = await json(
    await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: env('TIKTOK_CLIENT_KEY') ?? '',
        client_secret: env('TIKTOK_CLIENT_SECRET') ?? '',
        ...params,
      }),
    }),
    '틱톡 로그인',
  );
  if (!d.access_token) throw new ApiError(`틱톡 로그인 실패: ${d.error_description || d.error || '토큰 없음'}`, d.error);
  update(
    (s) =>
      (s.tiktok = {
        access_token: d.access_token,
        refresh_token: d.refresh_token, // 갱신할 때마다 바뀐다 → 매번 저장
        expires_at: Date.now() + (d.expires_in ?? 7200) * 1000,
        open_id: d.open_id,
      }),
  );
  return d.access_token as string;
}

async function tiktokToken() {
  const t = load().tiktok;
  if (!t || !env('TIKTOK_CLIENT_KEY')) throw new Error('틱톡 계정이 연결돼 있지 않아요');
  if (Date.now() < t.expires_at - 120_000) return t.access_token;
  return tiktokTokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh_token }).catch((e) => expired('tiktok', e, '틱톡 로그인이 만료됐어요. ‘틱톡 계정 연결’을 다시 눌러 주세요'));
}

/* ---------- 업로드 ---------- */
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clip = (s: string, n: number) => [...s].slice(0, n).join('');

async function uploadYoutube(item: QueueItem, file: string, publishAt?: string) {
  const token = await youtubeToken();
  const buf = await readFile(file);
  const meta = {
    snippet: {
      title: clip(item.title.replace(/[<>]/g, '').trim() || '숏폼', 100),
      description: clip(item.caption.replace(/[<>]/g, ''), 5000),
      categoryId: '22',
    },
    status: {
      privacyStatus: publishAt ? 'private' : 'public',
      ...(publishAt ? { publishAt } : {}),
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: item.ai,
    },
  };
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(buf.length),
    },
    body: JSON.stringify(meta),
  });
  if (!init.ok) await json(init, '유튜브 업로드 준비');
  const loc = init.headers.get('location');
  if (!loc) throw new Error('유튜브가 업로드 주소를 주지 않았어요');
  const d = await json(await fetch(loc, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: buf }), '유튜브 업로드');
  return {
    url: `https://youtube.com/shorts/${d.id}`,
    message: publishAt ? `예약됨 — ${new Date(publishAt).toLocaleString('ko-KR')}에 공개돼요` : d.status?.privacyStatus === 'private' ? '비공개로 올라갔어요 (구글 API 앱 인증 전이라 공개가 막혔을 수 있어요)' : '공개로 올렸어요',
  };
}

async function uploadInstagram(item: QueueItem, file: string) {
  return { url: await instagramReel(await readFile(file), item.caption, item.ai), message: '릴스로 게시했어요' };
}

/** 틱톡 청크 나누기: 64MB 이하는 한 번에, 넘으면 10MB씩 (마지막 조각이 나머지를 가진다) */
export function tiktokChunks(size: number) {
  const MB = 1024 * 1024;
  if (size <= 64 * MB) return { chunkSize: size, count: 1 };
  const chunkSize = 10 * MB;
  return { chunkSize, count: Math.floor(size / chunkSize) };
}

async function uploadTiktok(item: QueueItem, file: string) {
  const token = await tiktokToken();
  const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' };
  const tt = async (url: string, body: unknown, what: string) => {
    const d = await json(await fetch(url, { method: 'POST', headers: H, body: body === undefined ? undefined : JSON.stringify(body) }), what);
    if (d.error?.code && d.error.code !== 'ok') throw new ApiError(`${what} 실패: ${d.error.message || d.error.code}`, d.error.code);
    return d.data;
  };
  const info = await tt('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', undefined, '틱톡 계정 확인');
  const options: string[] = info.privacy_level_options ?? [];
  const buf = await readFile(file);
  const { chunkSize, count } = tiktokChunks(buf.length);

  const init = (privacy: string) =>
    tt(
      'https://open.tiktokapis.com/v2/post/publish/video/init/',
      {
        post_info: {
          title: clip(item.caption, 2200),
          privacy_level: privacy,
          brand_content_toggle: false,
          brand_organic_toggle: false,
          is_aigc: item.ai,
        },
        source_info: { source: 'FILE_UPLOAD', video_size: buf.length, chunk_size: chunkSize, total_chunk_count: count },
      },
      '틱톡 업로드 준비',
    );

  let privacy = options.includes('PUBLIC_TO_EVERYONE') ? 'PUBLIC_TO_EVERYONE' : 'SELF_ONLY';
  let started;
  try {
    started = await init(privacy);
  } catch (e) {
    // 심사 전 앱은 '비공개 계정'에 '나만 보기'로만 올릴 수 있다
    const unaudited = (x: unknown) => x instanceof ApiError && String(x.code).includes('unaudited');
    if (!unaudited(e)) throw e;
    privacy = 'SELF_ONLY';
    started = await init(privacy).catch((e2) => {
      throw unaudited(e2) ? new Error('틱톡이 막았어요. 심사 전 앱은 비공개 계정에만 올릴 수 있어요. 틱톡 앱 → 설정 → 개인정보 보호에서 ‘비공개 계정’을 켠 뒤 다시 올려 주세요') : e2;
    });
  }

  for (let i = 0; i < count; i++) {
    const start = i * chunkSize;
    const end = i === count - 1 ? buf.length : start + chunkSize;
    const res = await fetch(started.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${start}-${end - 1}/${buf.length}` },
      body: buf.subarray(start, end),
    });
    if (res.status !== 201 && res.status !== 206) throw new Error(`틱톡 영상 전송 실패 (${res.status})`);
  }

  for (let i = 0; i < 40; i++) {
    await sleep(10_000);
    const st = await tt('https://open.tiktokapis.com/v2/post/publish/status/fetch/', { publish_id: started.publish_id }, '틱톡 처리 확인');
    if (st.status === 'PUBLISH_COMPLETE') {
      return { url: undefined as string | undefined, message: privacy === 'SELF_ONLY' ? '나만 보기(비공개)로 올렸어요 — 틱톡 앱 심사 전이라 공개가 안 돼요' : '틱톡에 게시했어요' };
    }
    if (st.status === 'FAILED') throw new Error(`틱톡이 게시하지 못했어요: ${st.fail_reason || '이유 없음'}`);
  }
  throw new Error('틱톡 처리가 7분 넘게 끝나지 않았어요. 틱톡 앱에서 확인해 주세요');
}

/* ---------- 대기열 ---------- */
export function enqueue(input: { platforms: Platform[]; file: string; title: string; caption: string; ai: boolean; at?: string }) {
  if (!resolveVideo(input.file)) throw new Error('영상 파일을 찾지 못했어요. 다시 만든 뒤 올려 주세요');
  const now = Date.now();
  const at = input.at ? new Date(input.at) : new Date(now);
  if (Number.isNaN(at.getTime())) throw new Error('예약 시각이 올바르지 않아요');
  if (input.at && at.getTime() < now - 60_000) throw new Error('예약 시각이 이미 지났어요');
  const st = publishStatus();
  const missing = input.platforms.filter((p) => !st[p].connected);
  if (missing.length) throw new Error(`연결 안 된 곳이 있어요: ${missing.join(', ')}`);
  const items: QueueItem[] = input.platforms.map((platform) => ({
    id: randomBytes(6).toString('hex'),
    platform,
    file: input.file,
    title: input.title,
    caption: input.caption,
    ai: input.ai,
    // 유튜브는 예약 공개를 유튜브가 직접 해 주므로 지금 올리고 publishAt 만 넘긴다
    at: platform === 'youtube' ? new Date(now).toISOString() : at.toISOString(),
    status: 'waiting',
    publishAt: platform === 'youtube' && input.at ? at.toISOString() : undefined,
    created: new Date(now).toISOString(),
  }));
  update((s) => s.queue.push(...items));
  void runQueue();
  return items;
}

export function cancel(id: string) {
  update((s) => {
    const it = s.queue.find((q) => q.id === id);
    if (!it || it.status !== 'waiting') throw new Error('기다리는 중인 항목만 취소할 수 있어요');
    s.queue = s.queue.filter((q) => q.id !== id);
  });
}

/** 지금 올릴 차례인 항목 */
export function dueItems(queue: QueueItem[], now = Date.now()) {
  return queue.filter((q) => q.status === 'waiting' && new Date(q.at).getTime() <= now);
}

const g = globalThis as typeof globalThis & { __wingsfarmPublish?: { running: Set<string>; timer?: ReturnType<typeof setInterval> } };
const run = (g.__wingsfarmPublish ??= { running: new Set() });

function setItem(id: string, patch: Partial<QueueItem>) {
  update((s) => {
    const it = s.queue.find((q) => q.id === id);
    if (it) Object.assign(it, patch);
  });
}

export async function runQueue() {
  const key = memberKey();
  if (run.running.has(key)) return;
  run.running.add(key);
  try {
    // 지난번에 서버가 꺼지며 멈춘 항목은 다시 시도하지 않고 알려 준다 (두 번 올라가는 것 방지)
    update((s) => s.queue.forEach((q) => q.status === 'running' && Object.assign(q, { status: 'error', message: '올리는 도중 서버가 꺼졌어요. 플랫폼에서 올라갔는지 확인해 주세요' })));
    for (;;) {
      const item = dueItems(load().queue)[0];
      if (!item) break;
      setItem(item.id, { status: 'running', message: '올리는 중…' });
      try {
        const file = resolveVideo(item.file);
        if (!file) throw new Error('영상 파일이 지워졌어요');
        const r =
          item.platform === 'youtube' ? await uploadYoutube(item, file, item.publishAt) : item.platform === 'instagram' ? await uploadInstagram(item, file) : await uploadTiktok(item, file);
        setItem(item.id, { status: 'done', url: r.url, message: r.message });
      } catch (e) {
        setItem(item.id, { status: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    }
  } finally {
    run.running.delete(key);
  }
}

export function startPublishRunner() {
  if (run.timer) return;
  const each = async () => {
    if (threadsReady()) await threadsToken().catch((err) => console.error('[쓰레드 토큰]', err instanceof Error ? err.message : err));
    await keepInstagramToken().catch((err) => console.error('[인스타 토큰]', err instanceof Error ? err.message : err));
    await runQueue();
  };
  const tick = () => void (membersOn() ? forEachMember(each) : each()).catch((err) => console.error('[SNS 업로드 예약]', err));
  run.timer = setInterval(tick, 60_000);
  tick();
}
