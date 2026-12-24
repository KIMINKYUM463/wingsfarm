/**
 * 쿠팡 고객 문의 자동 답변.
 * 켜 두면 10분마다(PC: instrumentation 러너, Vercel: /api/auto-order/cron) 새 문의를 읽어 AI 답변을 단다.
 * 환불·파손 같은 클레임이나 모르는 사실이 필요한 문의는 보내지 않고 '확인 필요'로 남겨 판매자가 고쳐 보낸다.
 * 저장(.data/coupang-cs.json · Vercel은 Supabase)에는 설정·보낸 답변·초안만. 문의 원문과 고객 연락처는 남기지 않는다.
 */
import path from 'node:path';
import { zodTextFormat } from 'openai/helpers/zod';
import { BLANK, CsAutoSchema, cleanReply, csAutoPrompt, csUserText, DEFAULT_CS_SETTINGS, fromCenter, fromProduct, type CsAuto, type CsHandled, type CsHeld, type CsInquiry, type CsSettings } from '@/lib/coupangCs';
import { kstNow } from '@/lib/autoOrder';
import { OPENAI_MODEL, openaiClient } from '@/lib/server/openai';
import { wingConfigured } from '@/lib/server/coupangWing';
import { wing } from '@/server/market/coupang';
import { localStore, remoteStore, unavailableStore, type StoreBackend } from '@/server/autoOrder/store';
import { createSupabaseStorage, supabaseConfig } from '@/server/lever/supabaseStorage';
import { forEachMember } from '@/server/member/accounts';
import { dataDir, env, memberKey, memberPrefix, membersOn } from '@/server/member/context';

type Store = { settings: CsSettings; handled: CsHandled[]; held: Record<string, CsHeld>; log: { at: string; text: string }[] };

/** 한 번에 이보다 많이 AI에 보내지 않는다 (비용) — 나머지는 다음 차례에 */
const PER_RUN = 20;

const remoteConfig = process.env.VERCEL ? supabaseConfig() : null;
const remoteStorage = remoteConfig && createSupabaseStorage(remoteConfig);
const backends = new Map<string, StoreBackend>();
const running = new Set<string>();
function backend(): StoreBackend {
  const key = memberKey();
  let b = backends.get(key);
  if (!b) {
    const prefix = memberPrefix();
    b = remoteStorage ? remoteStore(remoteStorage, Date.now, prefix && `${prefix}/`, 'coupang-cs') : process.env.VERCEL ? unavailableStore : localStore(path.join(dataDir(), 'coupang-cs.json'));
    backends.set(key, b);
  }
  return b;
}

async function load(): Promise<Store> {
  const empty: Store = { settings: { ...DEFAULT_CS_SETTINGS }, handled: [], held: {}, log: [] };
  try {
    const s = JSON.parse((await backend().read()) ?? '') as Partial<Store>;
    return { ...empty, ...s, settings: { ...DEFAULT_CS_SETTINGS, ...s.settings } };
  } catch {
    return empty;
  }
}

/** 여러 서버가 같이 쓰는 저장소(Vercel)면 잠금을 쥐고, 같은 서버 안에서는 한 번에 하나씩 */
async function exclusive<T>(fn: (s: Store) => Promise<T>): Promise<T> {
  const key = memberKey();
  if (running.has(key)) throw new Error('쿠팡 문의를 처리하고 있어요. 잠시 뒤 다시 눌러 주세요.');
  running.add(key);
  const b = backend();
  const unlock = b.lock ? await b.lock() : null;
  try {
    if (b.lock && !unlock) throw new Error('다른 작업이 돌고 있어요. 잠시 뒤 다시 눌러 주세요.');
    const s = await load();
    const r = await fn(s);
    const cut = new Date(Date.now() - 30 * 86400_000).toISOString();
    s.handled = s.handled.filter((h) => h.at >= cut).slice(-500);
    s.log = s.log.slice(-200);
    await b.write(JSON.stringify(s, null, 2));
    return r;
  } finally {
    running.delete(key);
    await unlock?.().catch(() => {});
  }
}

const wingUser = () => env('COUPANG_WING_USER_ID')?.trim() ?? '';
const vendorId = () => env('COUPANG_VENDOR_ID')!.trim();
const dayAgo = (d: number) => kstNow(new Date(Date.now() - d * 86400_000)).date;
const note = (s: Store, text: string) => s.log.push({ at: new Date().toISOString(), text });

/** 등록상품 번호 → 상품명 (상품 문의에는 이름이 없다). 메모리에만 */
const names = new Map<string, string>();
async function productName(id: string) {
  const k = memberKey(id);
  if (!names.has(k)) {
    const r = await wing<{ data?: { sellerProductName?: string } }>('GET', `/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/${encodeURIComponent(id)}`).catch(() => null);
    names.set(k, r?.data?.sellerProductName ?? '');
  }
  return names.get(k)!;
}

/** 최근 7일, 아직 답하지 않은 문의 (고객센터 문의 먼저 — 24시간이 지나면 답할 수 없다) */
export async function listPending(): Promise<CsInquiry[]> {
  const base = `/v2/providers/openapi/apis/api/v5/vendors/${encodeURIComponent(vendorId())}`;
  const range = `inquiryStartAt=${dayAgo(6)}&inquiryEndAt=${kstNow().date}&vendorId=${encodeURIComponent(vendorId())}`;
  type Page<T> = { data?: { content?: T[]; pagination?: { totalPages?: number } } };
  const all = async <T>(p: string, q: string, size: number) => {
    const rows: T[] = [];
    for (let n = 1; n <= 10; n++) {
      const r = await wing<Page<T>>('GET', p, `${q}&pageNum=${n}&pageSize=${size}`);
      rows.push(...(r.data?.content ?? []));
      if (n >= (r.data?.pagination?.totalPages ?? 1)) break;
    }
    return rows;
  };
  const [center, product] = await Promise.all([
    all<Parameters<typeof fromCenter>[0][number]>(`${base}/callCenterInquiries`, `${range}&partnerCounselingStatus=NO_ANSWER`, 30).then(fromCenter),
    all<Parameters<typeof fromProduct>[0][number]>(`${base}/onlineInquiries`, `${range}&answeredType=NOANSWER`, 50).then(fromProduct),
  ]);
  for (const q of product) if (q.sellerProductId) q.product = await productName(q.sellerProductId);
  return [...center, ...product];
}

async function draft(q: CsInquiry, settings: CsSettings): Promise<CsAuto> {
  const client = openaiClient();
  if (!client) throw new Error('OpenAI 키가 없어요. 설정 → 연결 상태에서 넣어 주세요.');
  const r = await client.responses.parse({
    model: OPENAI_MODEL,
    input: [
      { role: 'system', content: csAutoPrompt(settings) },
      { role: 'user', content: csUserText(q) },
    ],
    text: { format: zodTextFormat(CsAutoSchema, 'cs_auto') },
  });
  if (!r.output_parsed) throw new Error('AI가 답변을 만들지 못했어요.');
  return { ...r.output_parsed, reply: cleanReply(r.output_parsed.reply) };
}

async function send(q: CsInquiry, content: string) {
  const vid = vendorId();
  const r =
    q.kind === 'product'
      ? await wing<{ code?: string | number; message?: string }>('POST', `/v2/providers/openapi/apis/api/v4/vendors/${encodeURIComponent(vid)}/onlineInquiries/${encodeURIComponent(q.id)}/replies`, '', { content, vendorId: vid, replyBy: wingUser() })
      : await wing<{ code?: string | number; message?: string }>('POST', `/v2/providers/openapi/apis/api/v4/vendors/${encodeURIComponent(vid)}/callCenterInquiries/${encodeURIComponent(q.id)}/replies`, '', { vendorId: vid, inquiryId: q.id, content, replyBy: wingUser(), parentAnswerId: q.parentAnswerId });
  if (String(r.code ?? '200') !== '200') throw new Error(`쿠팡: ${r.message ?? r.code}`);
}

const missing = () => [!wingConfigured() && '쿠팡 윙 Open API 키', !wingUser() && '윙 로그인 아이디(쿠팡 상품 등록 칸)', !env('OPENAI_API_KEY') && 'OpenAI 키'].filter(Boolean) as string[];

/** 화면용: 설정·지금 답을 기다리는 문의(쿠팡에서 바로 읽음)·보낸 답변·기록 */
export async function csStatus() {
  const s = await load();
  const need = missing();
  let pending: (CsInquiry & { held?: CsHeld })[] = [];
  let error = '';
  if (wingConfigured()) {
    try {
      pending = (await listPending()).map((q) => ({ ...q, held: s.held[q.key] }));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }
  return { settings: s.settings, missing: need, pending, handled: s.handled.slice(-50).reverse(), log: s.log.slice(-50).reverse(), error, vercel: Boolean(process.env.VERCEL) };
}

export const saveCsSettings = (patch: Partial<CsSettings>) =>
  exclusive(async (s) => {
    if (patch.on && !s.settings.on) note(s, '자동 답변을 켰어요');
    if (patch.on === false && s.settings.on) note(s, '자동 답변을 껐어요');
    s.settings = { ...s.settings, ...patch };
  });

const findPending = async (key: string) => {
  const q = (await listPending()).find((x) => x.key === key);
  if (!q) throw new Error('이미 답했거나 기간이 지난 문의예요. 새로고침해 주세요.');
  return q;
};

/** 버튼: AI 초안만 (보내지 않음) */
export const draftOne = (key: string) =>
  exclusive(async (s) => {
    const r = await draft(await findPending(key), s.settings);
    s.held[key] = { at: new Date().toISOString(), reason: r.needsHuman ? r.reason : '', reply: r.reply };
    return r;
  });

/** 버튼: 판매자가 확인한 답변 보내기 */
export const sendOne = (key: string, content: string) =>
  exclusive(async (s) => {
    const text = cleanReply(content);
    if (text.length < 2) throw new Error('답변을 2자 이상 써 주세요.');
    if (BLANK.test(text)) throw new Error('[확인: …] 부분을 채운 뒤 보내 주세요.');
    const q = await findPending(key);
    await send(q, text);
    delete s.held[key];
    s.handled.push({ key, at: new Date().toISOString(), by: 'manual', product: q.product, reply: text });
    note(s, `답변 보냄: ${q.product || '상품 문의'}`);
  });

/** 예약: 켜져 있으면 새 문의에 답한다. 보낸 수를 돌려준다 */
export async function runCs() {
  const pre = await load();
  if (!pre.settings.on || missing().length || running.has(memberKey())) return 0;
  return exclusive(async (s) => {
    if (!s.settings.on) return 0;
    const done = new Set(s.handled.map((h) => h.key));
    const pending = await listPending();
    // 쿠팡에서 답이 달린(윙에서 직접 답한) 문의의 초안은 치운다
    const live = new Set(pending.map((q) => q.key));
    for (const k of Object.keys(s.held)) if (!live.has(k)) delete s.held[k];
    let sent = 0;
    for (const q of pending.filter((x) => !done.has(x.key) && !s.held[x.key]).slice(0, PER_RUN)) {
      const at = new Date().toISOString();
      try {
        const r = await draft(q, s.settings);
        if (r.needsHuman || r.reply.length < 2 || BLANK.test(r.reply)) {
          s.held[q.key] = { at, reason: r.reason || '답에 필요한 정보가 없어요', reply: r.reply };
          continue;
        }
        await send(q, r.reply);
        s.handled.push({ key: q.key, at, by: 'auto', product: q.product, reply: r.reply });
        sent++;
      } catch (err) {
        s.held[q.key] = { at, reason: `자동 답변 실패: ${err instanceof Error ? err.message : String(err)}`, reply: '' };
      }
    }
    const held = pending.filter((q) => s.held[q.key]).length;
    if (sent || held) note(s, `자동 답변 ${sent}건${held ? ` · 확인 필요 ${held}건` : ''}`);
    return sent;
  });
}

export const runAllCs = () => (membersOn() ? forEachMember(runCs) : runCs());

let started = false;
export function startCsRunner() {
  if (started) return;
  started = true;
  const tick = () => void runAllCs().catch((err) => console.error('[쿠팡 문의 자동 답변]', err));
  setTimeout(tick, 60_000);
  setInterval(tick, 10 * 60_000).unref?.();
}
