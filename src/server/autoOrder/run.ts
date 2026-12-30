/**
 * 반자동 발주·송장 실행기.
 * 자동: 쿠팡 결제완료 주문 모으기 → 상품준비중 처리 → 발주 엑셀 만들기 → (사람이 올린) 송장 엑셀로 쿠팡 송장 입력.
 * 사람: 발주 엑셀을 어드민플러스에 올리기·예치금 결제·송장 엑셀 받기 (어드민플러스가 비공식 자동 접근을 금지).
 * 설정·진행 기록은 store.ts가 저장한다(PC: .data/auto-order.json, Vercel: Supabase) — 받는 분 정보는 저장하지 않는다.
 * 예약: PC·일반 서버는 1분마다 도는 러너(src/instrumentation.ts), Vercel은 vercel.json의 Cron이 /api/auto-order/cron을 부른다.
 * 꺼져 있던 동안의 예약은 다음에 돌 때 한 번 돌린다.
 */
import path from 'node:path';
import { adminplusRows, courierCode, needsSheet, phoneKey, pickJob, DEFAULT_SETTINGS, dueSlots, isShown, jobsFromSheets, kstNow, type AutoSettings, type Job, type TrackingRow } from '../../lib/autoOrder.ts';
import { createSupabaseStorage, supabaseConfig } from '../lever/supabaseStorage.ts';
import { forEachMember } from '@/server/member/accounts';
import { dataDir, memberKey, memberPrefix, membersOn } from '@/server/member/context';
import { localStore, remoteStore, unavailableStore, type StoreBackend } from './store.ts';
import { acknowledgeWing, getWingSheets, uploadWingInvoices, wingConfigured } from '../../lib/server/coupangWing.ts';

type Store = {
  settings: AutoSettings;
  jobs: Record<string, Job>;
  log: { at: string; text: string }[];
  lastRun: Record<string, string>;
};

/** Vercel에서만 Supabase를 쓴다 — PC에 Supabase 키를 넣어도 기존 .data 기록이 사라져 보이지 않게 */
const remoteConfig = process.env.VERCEL ? supabaseConfig() : null;
const remoteStorage = remoteConfig && createSupabaseStorage(remoteConfig);
function openBackend(): StoreBackend {
  const prefix = memberPrefix();
  if (remoteStorage) return remoteStore(remoteStorage, Date.now, prefix && `${prefix}/`);
  return process.env.VERCEL ? unavailableStore : localStore(path.join(dataDir(), 'auto-order.json'));
}

/**
 * 회원마다 따로 두는 실행 상태 (혼자 쓰기면 하나).
 * held: Vercel에서 작업이 도는 동안의 기록. 잠금을 쥐고 있으므로 다시 읽지 않고 이것을 고쳐 저장한다
 */
interface RunState {
  backend: StoreBackend;
  held: Store | null;
  running: string | null;
}
const states = new Map<string, RunState>();
function state(): RunState {
  const key = memberKey();
  let st = states.get(key);
  if (!st) states.set(key, (st = { backend: openBackend(), held: null, running: null }));
  return st;
}
const KEEP_DAYS = 30;

function parse(text: string | null): Store {
  const empty: Store = { settings: { ...DEFAULT_SETTINGS }, jobs: {}, log: [], lastRun: {} };
  if (!text) return empty;
  try {
    const s = JSON.parse(text) as Partial<Store>;
    const settings = { ...DEFAULT_SETTINGS, ...s.settings };
    if (!Array.isArray(settings.orderTimes)) settings.orderTimes = DEFAULT_SETTINGS.orderTimes;
    // 예전 '엑셀 받음' 상태는 운송장 대기로
    for (const j of Object.values(s.jobs ?? {})) if (!['new', 'invoiced', 'check'].includes(j.state)) j.state = 'new';
    return { ...empty, ...s, settings };
  } catch {
    return empty;
  }
}

async function load(): Promise<Store> {
  const { held, backend } = state();
  if (held) return held;
  const text = backend.read();
  return parse(text instanceof Promise ? await text : text);
}
function serialize(s: Store) {
  const cut = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString();
  for (const [k, j] of Object.entries(s.jobs)) if (j.updated < cut) delete s.jobs[k];
  s.log = s.log.slice(-300);
  return JSON.stringify(s, null, 2);
}
async function update<T>(fn: (s: Store) => T): Promise<T> {
  const { held, backend } = state();
  let s = held;
  if (!s) {
    // 로컬은 await 없이 읽고 써야 다른 요청이 끼어들지 않는다
    const text = backend.read();
    s = parse(text instanceof Promise ? await text : text);
  }
  const r = fn(s);
  const wrote = backend.write(serialize(s));
  if (wrote) await wrote;
  return r;
}
export const note = (text: string) => update((s) => void s.log.push({ at: new Date().toISOString(), text }));

export async function autoStatus() {
  const s = await load();
  const jobs = Object.values(s.jobs).filter(isShown).sort((a, b) => b.at.localeCompare(a.at));
  const count = (st: Job['state']) => jobs.filter((j) => j.state === st).length;
  return {
    coupang: wingConfigured(),
    settings: s.settings,
    counts: { new: count('new'), unsent: jobs.filter(needsSheet).length, check: count('check') },
    jobs: jobs.slice(0, 300),
    log: s.log.slice(-80).reverse(),
    running: state().running,
    /** Vercel에서 예약이 돌 준비가 안 됐으면 안내 (일반 서버는 없음) */
    setup: process.env.VERCEL
      ? [
          ...(remoteConfig ? [] : ['SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY (기록 저장)']),
          ...(process.env.CRON_SECRET?.trim() ? [] : ['CRON_SECRET (예약 실행)']),
        ]
      : undefined,
  };
}

/** 작업 밖에서 고칠 때: 여러 서버가 같이 쓰는 저장소면 잠금을 얻고 고친다 */
const edit = <T>(fn: (s: Store) => T): Promise<T> => (state().backend.lock ? exclusive('저장', () => update(fn)) : update(fn));

export function saveSettings(patch: Partial<AutoSettings>) {
  return edit((s) => {
    const next = { ...s.settings, ...patch };
    next.orderTimes = [...new Set((next.orderTimes ?? []).filter((t) => /^\d\d:\d\d$/.test(t)))].sort();
    // 예약을 새로 켠 날 이미 지난 시각은 오늘 돈 것으로 친다 — 켜자마자 갑자기 돌지 않게
    if (next.orderOn && !s.settings.orderOn) for (const t of next.orderTimes) s.lastRun[`order@${t}`] = kstNow().date;
    s.settings = next;
    return next;
  });
}

async function exclusive<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const st = state();
  const { backend } = st;
  if (st.running) throw new Error(`이미 '${st.running}' 작업이 돌고 있어요. 끝난 뒤 다시 눌러 주세요.`);
  st.running = name;
  let unlock: (() => Promise<void>) | null = null;
  try {
    if (backend.lock) {
      unlock = await backend.lock();
      if (!unlock) throw new Error('다른 작업이 돌고 있어요. 잠시 뒤 다시 눌러 주세요.');
    }
    // 로컬은 기록을 쥐지 않고 매번 파일을 읽는다 (작업 중에 바꾼 설정이 덮이지 않게)
    if (backend.lock) st.held = await load();
    return await fn();
  } finally {
    st.held = null;
    st.running = null;
    // 못 풀어도 작업 결과는 그대로 돌려준다 (잠금은 6분 뒤 저절로 풀림)
    await unlock?.().catch(() => {});
  }
}

const dayAgo = (days: number) => kstNow(new Date(Date.now() - days * 86400_000)).date;
const needCoupang = () => {
  if (!wingConfigured()) throw new Error('내 API 키에서 쿠팡 윙 Open API 키를 먼저 넣어 주세요.');
};

/** 최근 7일 결제완료 주문을 모아 상품준비중으로 바꾸고 '새 주문'으로 기록한다 */
async function collect(trigger: string) {
  const now = new Date().toISOString();
  const sheets = await getWingSheets(dayAgo(7), kstNow().date, ['ACCEPT']);
  const known = (await load()).jobs;
  const fresh = jobsFromSheets(sheets, now).filter((j) => !known[j.box]);
  if (fresh.length) {
    await update((s) => fresh.forEach((j) => (s.jobs[j.box] = j)));
    // 상품준비중이면 고객 단순 취소가 막히고 송장을 넣을 수 있다. 실패한 상자는 송장 입력 때 다시 시도
    const acked = await acknowledgeWing(fresh.map((j) => j.box)).catch(() => [] as string[]);
    if (acked.length < fresh.length) await note(`쿠팡 상품준비중 처리 ${acked.length}/${fresh.length}건 (나머지는 송장 입력 때 다시 시도)`);
  }
  await note(`[${trigger}] 새 주문 ${fresh.length}건 모음`);
  return fresh.length;
}

export const runCollect = (trigger = '버튼') =>
  exclusive('주문 모으기', async () => {
    needCoupang();
    return { added: await collect(trigger) };
  });

/**
 * 어드민플러스에 올릴 발주 엑셀 행. 아직 안 받은 주문(또는 boxes로 고른 주문)을 쿠팡에서 다시 읽어 받는 분을 채운다.
 * 행은 화면에서 xlsx로 만들고 서버에는 저장하지 않는다.
 */
export const orderSheet = (boxes?: string[], names?: Record<string, [string, string]>) =>
  exclusive('발주 엑셀', async () => {
    needCoupang();
    const jobs = Object.values((await load()).jobs);
    const want = new Set((boxes ? jobs.filter((j) => j.state === 'new' && boxes.includes(j.box)) : jobs.filter(needsSheet)).map((j) => j.box));
    if (!want.size) return { rows: [] as string[][], count: 0, missing: 0 };
    const rows = adminplusRows(await getWingSheets(dayAgo(30), kstNow().date, ['ACCEPT', 'INSTRUCT']), want, names);
    const found = new Set(rows.slice(1).map((r) => r[0]));
    const at = new Date().toISOString();
    await update((s) => {
      for (const b of want) {
        if (!s.jobs[b]) continue;
        Object.assign(s.jobs[b], found.has(b) ? { sentAt: at, updated: at } : { state: 'check', message: '쿠팡에서 주문을 찾지 못했어요. 취소됐거나 이미 출고된 주문인지 확인해 주세요.', updated: at });
      }
    });
    const missing = want.size - found.size;
    await note(`발주 엑셀 ${found.size}건 받음${missing ? ` · 못 찾은 주문 ${missing}건` : ''}`);
    return { rows, count: found.size, missing };
  });

/** 어드민플러스 송장 엑셀에서 읽은 운송장 → 쿠팡 송장 입력 */
export const applyTrackings = (rows: TrackingRow[], label = '송장 엑셀') =>
  exclusive('송장 입력', async () => {
    needCoupang();
    // 송장 입력이 필요한 건 쿠팡에서 아직 결제완료·상품준비중인 주문뿐. 기간 전체 엑셀을 올려도
    // 이미 출고(송장 입력)된 주문·30일 지난 주문은 여기 없으므로 건너뛴다.
    const now = new Date().toISOString();
    const sheets = await getWingSheets(dayAgo(30), kstNow().date, ['ACCEPT', 'INSTRUCT']);
    const open = jobsFromSheets(sheets, now);
    const openBox = new Set(open.map((j) => j.box));
    // 받는 분 이름+연락처 → 묶음배송번호 (메모리에서만)
    const byPerson = new Map<string, Set<string>>();
    for (const sh of sheets) {
      const rc = sh.receiver ?? {};
      for (const ph of [rc.safeNumber, rc.receiverNumber]) {
        if (!rc.name || !ph) continue;
        const k = phoneKey(rc.name, ph);
        byPerson.set(k, (byPerson.get(k) ?? new Set()).add(String(sh.shipmentBoxId ?? sh.orderId)));
      }
    }
    await update((x) => {
      for (const j of open) if (!x.jobs[j.box]) x.jobs[j.box] = j;
    });
    const s = await load();
    // 엑셀 주문번호(묶음배송번호·쿠팡 주문번호)와 받는 분 이름+연락처로 후보 상자를 모으고, 상품명으로 고른다
    const all = Object.values(s.jobs);
    const candidates = (row: TrackingRow) => [
      ...(row.box ? all.filter((j) => j.box === row.box || j.orderId === row.box) : []),
      ...[...(byPerson.get(phoneKey(row.name, row.phone)) ?? [])].map((b) => s.jobs[b]).filter(Boolean),
    ];
    const taken = new Set<string>();
    const items = [];
    const ready = new Map<string, TrackingRow>();
    let unknown = 0;
    let skipped = 0;
    const at = new Date().toISOString();
    for (const row of rows) {
      const cands = candidates(row);
      const j = pickJob(row, cands, openBox, taken);
      const r = j ? { ...row, box: j.box } : row;
      if (!j) {
        // 후보는 있는데 모두 이번에 송장을 받음 = 같은 상자의 추가 송장(2박스 등) → 첫 송장만 쓴다
        if (cands.length) skipped++;
        else unknown++;
        continue;
      }
      taken.add(j.box);
      if (!openBox.has(j.box)) {
        skipped++;
        if (j.state !== 'invoiced') await update((x) => Object.assign(x.jobs[j.box], { state: 'invoiced', courier: r.courier, invoice: r.invoice, message: '쿠팡에서 이미 출고 처리된 주문', updated: at }));
        continue;
      }
      const code = courierCode(r.courier);
      if (!code) {
        await update((x) => Object.assign(x.jobs[r.box], { state: 'check', courier: r.courier, invoice: r.invoice, message: `쿠팡에 없는 택배사예요: ${r.courier || '(빈칸)'} — 윙에서 직접 입력해 주세요`, updated: at }));
        continue;
      }
      ready.set(r.box, r);
      for (const it of j.items) items.push({ shipmentBoxId: r.box, orderId: j.orderId, vendorItemId: it.vendorItemId, deliveryCompanyCode: code, invoiceNumber: r.invoice, accept: true });
    }
    const boxes = items.length ? await uploadWingInvoices(items) : [];
    let uploaded = 0;
    let failed = 0;
    await update((x) => {
      for (const b of boxes) {
        const r = ready.get(b.shipmentBoxId)!;
        if (b.ok) uploaded++;
        else failed++;
        Object.assign(x.jobs[b.shipmentBoxId], b.ok ? { state: 'invoiced', courier: r.courier, invoice: r.invoice, message: undefined, updated: at } : { state: 'check', courier: r.courier, invoice: r.invoice, message: `쿠팡 송장 입력 실패: ${b.message}`, updated: at });
      }
    });
    await note(`${label}: 쿠팡 입력 ${uploaded}건${failed ? ` · 실패 ${failed}건` : ''}${skipped ? ` · 이미 입력 ${skipped}건` : ''}${unknown ? ` · 이미 끝났거나 30일 지난 주문 ${unknown}건 건너뜀` : ''}`);
    return { uploaded, failed, skipped, unknown };
  });

/** 확인 필요 건을 다시 엑셀 받기 전으로 / 완료로 */
export function resetJob(box: string, state: 'new' | 'invoiced') {
  return edit((s) => {
    if (s.jobs[box]) Object.assign(s.jobs[box], { state, message: undefined, updated: new Date().toISOString() });
  });
}

/** 턴업 발주 번호를 붙이거나(id) 뗀다(취소) */
export function markB2b(boxes: string[], id?: string) {
  return edit((s) => {
    for (const b of boxes) if (s.jobs[b]) Object.assign(s.jobs[b], { b2b: id, message: undefined, updated: new Date().toISOString() });
  });
}

/** 진행 상황에 이유를 남긴다 (턴업팜 발주 실패 등). 같은 말이면 그대로 */
export function flagJob(box: string, message: string, check = false) {
  return edit((s) => {
    const j = s.jobs[box];
    if (j && (j.message !== message || (check && j.state !== 'check'))) Object.assign(j, { message, ...(check && { state: 'check' as const }), updated: new Date().toISOString() });
  });
}

/** 진행 상황에서 숨기기 — 쿠팡 주문은 그대로 */
export function hideJob(box: string) {
  return edit((s) => {
    if (s.jobs[box]) Object.assign(s.jobs[box], { hidden: true, updated: new Date().toISOString() });
  });
}

/* ---------- 예약 ---------- */
/** 시각이 지난 예약을 돌린다. 돈 예약 수를 돌려준다. 다른 작업이 도는 중이면 던지고, 다음 번에 다시 시도된다 */
export async function runDue() {
  const s = await load();
  const ran = dueSlots(s.settings, s.lastRun).length ? await collectDue() : 0;
  // 턴업팜 자동 발주·송장 — 잠금 밖에서 (발주·송장 입력이 각자 잠금을 쥔다)
  if (s.settings.turnupOn) {
    const { turnupTick } = await import('../b2b/run.ts');
    await turnupTick(ran > 0).catch((err) => note(`[턴업팜] 실패: ${err instanceof Error ? err.message : String(err)}`));
  }
  return ran;
}

const collectDue = () =>
  exclusive('예약 주문 모으기', async () => {
    const now = await load();
    const slots = dueSlots(now.settings, now.lastRun);
    for (const slot of slots) {
      await update((x) => (x.lastRun[slot] = kstNow().date));
      const time = slot.split('@')[1];
      try {
        needCoupang();
        await collect(`예약 ${time}`);
      } catch (err) {
        await note(`[예약 ${time}] 실패: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return slots.length;
  });

/** 회원 모드면 회원마다 자기 키·기록으로, 아니면 한 번 */
export const runAllDue = async () => (membersOn() ? forEachMember(async () => (state().running ? 0 : runDue())) : state().running ? 0 : runDue());

let started = false;
export function startAutoOrderRunner() {
  if (started) return;
  started = true;
  const tick = () => void runAllDue().catch((err) => console.error('[자동 발주 예약]', err));
  setTimeout(tick, 20_000);
  setInterval(tick, 60_000).unref?.();
}
