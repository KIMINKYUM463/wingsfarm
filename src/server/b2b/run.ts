/**
 * 턴업팜 파트너 포털(wingsfarm-b2b.vercel.app) 연동 — 수강생 각자의 포털 계정(내 API 키의 TURNUP_LOGIN·TURNUP_PASSWORD)으로.
 * 발주: 모은 쿠팡 주문 → 포털 주문(예치금 결제, 외부주문번호 = 묶음배송번호). 입금(예치금 충전)·결제는 수강생이 포털에서.
 * 송장: 포털 주문에 운송장이 붙으면 내 쿠팡에 자동 입력. 받는 분 정보는 포털로 보낼 때만 쓰고 저장하지 않는다.
 */
import { createHash } from 'node:crypto';
import { kstNow, type TrackingRow } from '../../lib/autoOrder.ts';
import { aliasOf, optionFor, turnupOrders, type TurnupMapping, type TurnupOption, type TurnupOrder } from '../../lib/turnup.ts';
import { getWingSheets, wingConfigured } from '../../lib/server/coupangWing.ts';
import { env, memberKey } from '@/server/member/context';
import { applyTrackings, autoStatus, flagJob, markB2b, note, saveSettings } from '../autoOrder/run.ts';

export const TURNUP_URL = (process.env.TURNUP_URL || 'https://wingsfarm-b2b.vercel.app').replace(/\/$/, '');

const login = () => env('TURNUP_LOGIN')?.trim() ?? '';
export const turnupConfigured = () => Boolean(login() && env('TURNUP_PASSWORD')?.trim());

/** 회원 → 포털 로그인 쿠키 (서버 메모리에만) */
const cookies = new Map<string, string>();

async function signIn() {
  if (!turnupConfigured()) throw new Error('내 API 키에서 턴업팜 아이디·비밀번호를 먼저 넣어 주세요.');
  const res = await fetch(`${TURNUP_URL}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login: login(), password: env('TURNUP_PASSWORD')!.trim() }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`턴업팜 로그인 실패: ${((await res.json().catch(() => ({}))) as { error?: string }).error ?? res.status}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!cookie) throw new Error('턴업팜 로그인 응답에 세션이 없어요.');
  cookies.set(memberKey(login()), cookie);
  return cookie;
}

async function api<T>(method: 'GET' | 'POST', path: string, body?: unknown, retry = true): Promise<T> {
  const cookie = cookies.get(memberKey(login())) ?? (await signIn());
  const res = await fetch(`${TURNUP_URL}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 401 && retry) {
    cookies.delete(memberKey(login()));
    return api(method, path, body, false);
  }
  const json = (await res.json().catch(() => ({ error: `턴업팜 응답을 읽지 못했어요 (${res.status})` }))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(json.error ?? `턴업팜 오류 ${res.status}`));
  return json as T;
}

type PortalState = {
  user: { name?: string; company?: string };
  deposit: number;
  orders: TurnupOrder[];
  mappings: TurnupMapping[];
  products?: { id: string; name: string; soldOut?: boolean; options: { id: number | string; name: string; price: number; soldOut?: boolean }[] }[];
};

async function portal() {
  const s = await api<PortalState>('GET', '/state?products=1');
  const options: TurnupOption[] = (s.products ?? []).flatMap((p) => p.options.map((o) => ({ id: o.id, productName: p.name, name: o.name, price: o.price, soldOut: p.soldOut || o.soldOut })));
  return { ...s, options, mappings: s.mappings ?? [] };
}

/** 화면: 연결 상태·예치금·상품·연결·내 쿠팡 발주 */
export async function turnupStatus() {
  if (!turnupConfigured()) return { configured: false as const, url: TURNUP_URL };
  const s = await portal();
  return {
    configured: true as const,
    url: TURNUP_URL,
    user: s.user?.company || s.user?.name || login(),
    deposit: s.deposit ?? 0,
    options: s.options.filter((o) => !o.soldOut),
    mappings: s.mappings,
    orders: (s.orders ?? []).filter((o) => o.channel === '쿠팡' || o.source === '윙스팜AI').slice(0, 50),
    self: (await autoStatus()).settings.turnupSelf ?? [],
  };
}

/** 직접 소싱 상품으로 표시하거나(true) 푼다 — 턴업팜에 발주하지 않는다 */
export async function saveSelf(name: string, on: boolean) {
  const a = aliasOf(name);
  const cur = (await autoStatus()).settings.turnupSelf ?? [];
  await saveSettings({ turnupSelf: on ? [...new Set([...cur, a])] : cur.filter((x) => x !== a) });
}

/** 쿠팡 상품 이름 ↔ 턴업 옵션 (포털 별칭에 저장) */
export const saveLink = (name: string, optionId: string) => api('POST', '/aliases', { alias: aliasOf(name), optionId: /^\d+$/.test(optionId) ? Number(optionId) : optionId });

/** 같은 묶음은 몇 번을 보내도 같은 requestId — 포털이 중복 접수를 막는다. 포털에서 취소된 뒤 다시 보낼 때는(retry) 새 번호 */
const requestId = (box: string, retry: number) => {
  const h = createHash('sha256').update(`wingsfarm:${box}${retry ? `#${retry}` : ''}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** 아직 발주 안 한 쿠팡 주문 중 턴업 상품이 모두 연결된 것을 포털에 발주 */
export async function submitTurnup() {
  if (!wingConfigured()) throw new Error('내 API 키에서 쿠팡 윙 Open API 키를 먼저 넣어 주세요.');
  const st = await autoStatus();
  const jobs = st.jobs.filter((j) => j.state === 'new' && !j.sentAt && !j.b2b && !j.hidden);
  const selfSet = new Set(st.settings.turnupSelf ?? []);
  if (!jobs.length) return { count: 0, unlinked: 0, self: 0, failed: 0, errors: [] as string[] };
  const s = await portal();
  // 포털에 이미 같은 묶음배송번호로 들어간 주문은 다시 보내지 않는다 (포털에서 직접 넣었거나 지난번 응답을 못 받은 경우)
  const placed = new Map((s.orders ?? []).filter((o) => o.status !== '취소' && o.externalId).map((o) => [o.externalId!, o.id]));
  for (const j of jobs) if (placed.has(j.box)) await markB2b([j.box], placed.get(j.box));
  const want = new Set(jobs.filter((j) => !placed.has(j.box)).map((j) => j.box));
  if (!want.size) return { count: 0, unlinked: 0, self: 0, failed: 0, errors: [] as string[] };
  const day = (n: number) => kstNow(new Date(Date.now() - n * 86400_000)).date;
  const sheets = await getWingSheets(day(30), kstNow().date, ['ACCEPT', 'INSTRUCT']);
  const { orders, missing, self, mixed } = turnupOrders(sheets, want, (name) => (selfSet.has(aliasOf(name)) ? null : optionFor(name, s.options, s.mappings)?.id), kstNow().date);
  for (const box of missing) await flagJob(box, '턴업팜 상품을 아직 고르지 않았어요 — 2단계 턴업팜 발주에서 상품을 골라 주세요.');
  for (const box of self) await flagJob(box, '직접 소싱 상품이라 턴업팜에 발주하지 않아요.');
  for (const box of mixed) await flagJob(box, '직접 소싱 상품과 턴업팜 상품이 한 묶음이라 자동 발주하지 않았어요 — 따로 처리해 주세요.');
  const cancelled = (box: string) => (s.orders ?? []).filter((o) => o.externalId === box && o.status === '취소').length;
  let count = 0;
  const errors: string[] = [];
  for (const o of orders) {
    try {
      const made = await api<{ orders?: { id: string }[] } | { id: string }[]>('POST', '/orders', { orders: [{ ...o, requestId: requestId(o.externalId, cancelled(o.externalId)), allowDuplicate: false }] });
      const id = (Array.isArray(made) ? made : made.orders)?.[0]?.id ?? 'turnup';
      await markB2b([o.externalId], id);
      count++;
    } catch (err) {
      // 포털 문구 앞의 받는 분 이름은 빼고 남긴다 (받는 분 정보는 저장하지 않음)
      const why = (err instanceof Error ? err.message : String(err)).replace(`${o.customerName}: `, '');
      errors.push(`${o.items.map((it) => it.externalName).join(', ')}: ${why}`);
      await flagJob(o.externalId, `턴업팜 발주 실패: ${why}`);
    }
  }
  if (count) await note(`[턴업팜] ${count}건 발주${errors.length ? ` · 실패 ${errors.length}건` : ''}`);
  return { count, unlinked: missing.length, self: self.length + mixed.length, failed: errors.length, errors };
}

/** 포털 주문에 붙은 운송장 → 내 쿠팡 송장 입력 */
export async function syncTurnupTracking() {
  const waiting = new Set((await autoStatus()).jobs.filter((j) => j.state === 'new' && j.b2b).map((j) => j.box));
  if (!waiting.size) return { uploaded: 0 };
  const s = await api<PortalState>('GET', '/state');
  // 턴업팜에서 취소된 발주는 '확인 필요'로 — 자동으로 다시 발주하지 않고, '운송장 대기로'를 누르면 다시 발주할 수 있다
  const alive = new Set((s.orders ?? []).filter((o) => o.status !== '취소').map((o) => o.externalId));
  for (const o of s.orders ?? [])
    if (o.status === '취소' && o.externalId && waiting.has(o.externalId) && !alive.has(o.externalId)) {
      await markB2b([o.externalId]);
      await flagJob(o.externalId, '턴업팜에서 취소된 발주예요. 다시 발주하려면 ‘운송장 대기로’를 눌러 주세요.', true);
      waiting.delete(o.externalId);
    }
  const rows: TrackingRow[] = (s.orders ?? [])
    .filter((o) => o.trackingNo && o.externalId && waiting.has(o.externalId) && o.status !== '취소')
    .map((o) => ({ box: o.externalId!, courier: o.carrier ?? '', invoice: String(o.trackingNo), name: '', phone: '', product: '' }));
  if (!rows.length) return { uploaded: 0 };
  return applyTrackings(rows, '턴업팜 송장');
}

/**
 * 예약 러너(PC 1분·Vercel 10분마다)가 부른다. 주문을 새로 모았으면 바로, 아니면 20분마다
 * 연결이 끝난 주문 발주(나중에 상품을 고른 주문·지난번 실패한 주문도) + 송장 가져오기.
 */
const lastTick = new Map<string, number>();
export async function turnupTick(collected: boolean) {
  if (!turnupConfigured() || !wingConfigured()) return;
  const k = memberKey('turnup');
  if (!collected && Date.now() - (lastTick.get(k) ?? 0) < 20 * 60_000) return;
  lastTick.set(k, Date.now());
  // 발주가 실패해도 송장은 가져온다
  const fail = (err: unknown) => note(`[턴업팜] 실패: ${err instanceof Error ? err.message : String(err)}`);
  await submitTurnup().catch(fail);
  await syncTurnupTracking().catch(fail);
}
