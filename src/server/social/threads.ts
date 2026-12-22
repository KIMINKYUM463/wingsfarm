/**
 * 쓰레드 글 올리기 (Threads API). 글 하나씩 올리고, 다음 글은 앞 글의 답글로 달아 이어지는 글을 만든다.
 * 토큰: 설정에 넣은 토큰이 1시간짜리면 60일짜리로 바꾸고, 7일마다 늘려서 .data/social.json 에 둔다 (publish.ts 의 1분 러너가 부른다).
 */
import { createHash } from 'node:crypto';
import { env } from '@/server/member/context';
import { THREADS_MAX, threadsLength, threadsTopic } from '@/lib/threadsText';
import { json, load, sleep, update } from './publish.ts';

const GRAPH = 'https://graph.threads.com';
const DAY = 86_400_000;

export const threadsReady = () => !!(env('THREADS_ACCESS_TOKEN') && env('THREADS_APP_SECRET'));

const tokenCall = (path: string, q: Record<string, string>) => fetch(`${GRAPH}/${path}?${new URLSearchParams(q)}`, { signal: AbortSignal.timeout(30_000) });

export async function threadsToken(now = Date.now()): Promise<string> {
  const given = env('THREADS_ACCESS_TOKEN')?.trim();
  const secret = env('THREADS_APP_SECRET')?.trim();
  if (!given || !secret) throw new Error('쓰레드 토큰이 없어요. 설정 → 연결 상태에서 먼저 넣어 주세요');
  const from = createHash('sha256').update(`${given}|${secret}`).digest('hex');
  let t = load().threads;
  if (t?.from !== from) {
    // 새로 넣은 토큰. 이미 60일짜리면 교환이 거절되므로 그대로 쓴다
    const res = await tokenCall('access_token', { grant_type: 'th_exchange_token', client_secret: secret, access_token: given });
    if (res.status >= 500) throw new Error('쓰레드 서버가 응답하지 않아요. 잠시 뒤 다시 해 주세요');
    const d = res.ok ? await res.json() : {};
    t = { from, token: d.access_token || given, at: now };
    const next = t;
    update((s) => (s.threads = next));
  } else if (now - t.at > 7 * DAY && now - (t.tried ?? 0) > DAY) {
    const res = await tokenCall('refresh_access_token', { grant_type: 'th_refresh_token', access_token: t.token }).catch(() => null);
    const d = res?.ok ? await res.json() : {};
    t = d.access_token ? { from, token: d.access_token, at: now } : { ...t, tried: now };
    const next = t;
    update((s) => (s.threads = next));
  }
  return t.token;
}

async function call(path: string, what: string, body?: Record<string, string>) {
  const res = await fetch(`${GRAPH}/v1.0/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${await threadsToken()}` },
    body: body && new URLSearchParams(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 401 || (!res.ok && (await res.clone().json().catch(() => ({})))?.error?.code === 190)) {
    throw new Error('쓰레드 토큰이 만료됐거나 잘못됐어요. 토큰을 새로 받아 설정에 넣어 주세요');
  }
  return json(res, what);
}

export const threadsMe = async () => ({ username: String((await call('me?fields=username', '쓰레드 계정 확인')).username ?? '') });

/** 만들어 둔 글(container)을 게시하지 못했을 때 — 다시 누르면 같은 글로 이어서 해서 두 번 올라가지 않는다 */
export class ThreadsPostError extends Error {
  container: string;
  constructor(message: string, container: string) {
    super(message);
    this.container = container;
  }
}

const ID = /^\d{1,40}$/;

export async function threadsPost(input: { text: string; replyTo?: string; topic?: string; container?: string }, wait = 2_000) {
  const text = input.text.trim();
  if (!text) throw new Error('빈 글은 올릴 수 없어요');
  if (threadsLength(text) > THREADS_MAX) throw new Error(`글 하나는 ${THREADS_MAX}자까지예요 (지금 ${threadsLength(text)}자)`);
  for (const id of [input.replyTo, input.container]) if (id && !ID.test(id)) throw new Error('글 번호가 올바르지 않아요');

  const status = (id: string) => call(`${id}?fields=status,error_message`, '쓰레드 처리 확인');
  let box = input.container ?? '';
  try {
    if (box && ['EXPIRED', 'ERROR'].includes((await status(box)).status)) box = '';
    if (!box) {
      const topic = threadsTopic(input.topic ?? '');
      const made = await call('me/threads', '쓰레드 글 준비', {
        media_type: 'TEXT',
        text,
        ...(input.replyTo ? { reply_to_id: input.replyTo } : {}),
        ...(topic ? { topic_tag: topic } : {}),
      });
      box = String(made.id);
    }
    for (let i = 0; ; i++) {
      const st = await status(box);
      if (st.status === 'FINISHED' || st.status === 'PUBLISHED') break;
      if (st.status === 'ERROR' || st.status === 'EXPIRED') throw new Error(`쓰레드가 글을 처리하지 못했어요: ${st.error_message || st.status}`);
      if (i >= 30) throw new Error('쓰레드 처리가 오래 걸려요. 잠시 뒤 이어서 올려 주세요');
      await sleep(wait);
    }
    // 이미 게시된 container면 쓰레드가 새로 올리지 않고 그 글 번호를 돌려준다
    const { id } = await call('me/threads_publish', '쓰레드 게시', { creation_id: box });
    const link = await call(`${id}?fields=permalink`, '쓰레드 주소 확인').catch(() => ({}));
    return { id: String(id), url: link.permalink as string | undefined };
  } catch (e) {
    throw new ThreadsPostError(e instanceof Error ? e.message : String(e), box);
  }
}
