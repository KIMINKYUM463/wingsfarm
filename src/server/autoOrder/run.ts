/**
 * 자동 발주·송장 실행기.
 * 쿠팡 결제완료 주문 → 어드민플러스 발주 → 예치금 결제(확인 후 또는 자동) → 쿠팡 상품준비중
 * → 거래처 운송장이 나오면 쿠팡 송장 입력.
 * 설정·상품 연결·진행 기록은 .data/auto-order.json (받는 분 정보는 저장하지 않는다).
 * 예약은 1분마다 도는 러너(src/instrumentation.ts)가 처리한다. PC·서버가 꺼져 있었으면 켜진 뒤 밀린 예약을 돌린다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildDrafts, courierCode, DEFAULT_SETTINGS, dueSlots, kstNow, type AutoSettings, type Job, type Match } from '../../lib/autoOrder.ts';
import { acknowledgeWing, getWingSheets, uploadWingInvoices, wingConfigured } from '../../lib/server/coupangWing.ts';
import { adminplusApi, adminplusApiConfigured } from './adminplusApi.ts';
import { adminplusWeb, adminplusWebConfigured } from './adminplusWeb.ts';
import type { Supplier } from './types.ts';

type Store = {
  settings: AutoSettings;
  matches: Record<string, Match>;
  /** 윙스팜에서 등록한 쿠팡 상품(등록상품ID) → 거래처 상품 */
  links: Record<string, Match>;
  jobs: Record<string, Job>;
  log: { at: string; text: string }[];
  lastRun: Record<string, string>;
};

const FILE = path.join(process.cwd(), '.data', 'auto-order.json');
const KEEP_DAYS = 30;

function load(): Store {
  const empty: Store = { settings: { ...DEFAULT_SETTINGS }, matches: {}, links: {}, jobs: {}, log: [], lastRun: {} };
  if (!existsSync(FILE)) return empty;
  try {
    const s = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Store>;
    return { ...empty, ...s, settings: { ...DEFAULT_SETTINGS, ...s.settings } };
  } catch {
    return empty;
  }
}
function save(s: Store) {
  mkdirSync(path.dirname(FILE), { recursive: true });
  // 오래된 완료 건·기록은 줄인다
  const cut = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString();
  for (const [k, j] of Object.entries(s.jobs)) if (j.updated < cut && (j.state === 'invoiced' || j.state === 'unmatched')) delete s.jobs[k];
  s.log = s.log.slice(-300);
  writeFileSync(FILE, JSON.stringify(s, null, 2));
}
function update<T>(fn: (s: Store) => T): T {
  const s = load();
  const r = fn(s);
  save(s);
  return r;
}
const note = (text: string) => update((s) => void s.log.push({ at: new Date().toISOString(), text }));

/** API 키가 있으면 API, 없으면 아이디·비밀번호(웹) */
export function supplier(): Supplier | null {
  if (adminplusApiConfigured()) return adminplusApi;
  if (adminplusWebConfigured()) return adminplusWeb;
  return null;
}

export function autoStatus() {
  const s = load();
  const sup = supplier();
  const jobs = Object.values(s.jobs).sort((a, b) => b.at.localeCompare(a.at));
  const waiting = jobs.filter((j) => j.state === 'ordered' && j.orderKey);
  return {
    supplier: sup?.kind ?? null,
    coupang: wingConfigured(),
    settings: s.settings,
    matches: s.matches,
    jobs: jobs.slice(0, 300),
    waitingPay: { count: waiting.length, total: waiting.reduce((a, j) => a + (j.amount ?? 0), 0) },
    log: s.log.slice(-80).reverse(),
    running,
  };
}

export function saveSettings(patch: Partial<AutoSettings>) {
  return update((s) => {
    const next = { ...s.settings, ...patch };
    next.invoiceTimes = [...new Set(next.invoiceTimes.filter((t) => /^\d\d:\d\d$/.test(t)))].sort();
    next.dailyCap = Math.max(0, Math.round(Number(next.dailyCap) || 0));
    // 예약을 새로 켠 날 이미 지난 시각은 오늘 돈 것으로 친다 — 켜자마자 갑자기 발주·결제되지 않게
    const today = kstNow().date;
    if (next.orderOn && !s.settings.orderOn) s.lastRun[`order@${next.orderTime}`] = today;
    if (next.invoiceOn && !s.settings.invoiceOn) for (const t of next.invoiceTimes) s.lastRun[`invoice@${t}`] = today;
    s.settings = next;
    return next;
  });
}

export function setMatch(vendorItemId: string, match: Match | null) {
  update((s) => {
    if (match) s.matches[vendorItemId] = { ...match, qty: Math.max(1, Math.round(match.qty) || 1) };
    else delete s.matches[vendorItemId];
  });
}

/** 상품 등록 때 고른 거래처 상품 — 그 상품의 주문은 옵션 연결 없이 자동 발주된다 */
export function linkProduct(sellerProductId: string, match: Match) {
  update((s) => void (s.links[sellerProductId] = { ...match, qty: Math.max(1, Math.round(match.qty) || 1) }));
}

let running: string | null = null;
async function exclusive<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (running) throw new Error(`이미 '${running}' 작업이 돌고 있어요. 끝난 뒤 다시 눌러 주세요.`);
  running = name;
  try {
    return await fn();
  } finally {
    running = null;
  }
}

const dayAgo = (days: number) => kstNow(new Date(Date.now() - days * 86400_000)).date;

/** 발주: 최근 7일 결제완료 주문을 거래처에 넣고, 자동 결제면 이어서 결제한다 */
export function runOrder(trigger = '버튼') {
  return exclusive('발주', async () => {
    const sup = supplier();
    if (!sup) throw new Error('설정 → 연결 상태에서 어드민플러스(API 키 또는 아이디·비밀번호)를 먼저 넣어 주세요.');
    if (!wingConfigured()) throw new Error('설정 → 연결 상태에서 쿠팡 윙 Open API 키를 먼저 넣어 주세요.');

    const now = new Date().toISOString();
    const sheets = await getWingSheets(dayAgo(7), kstNow().date, ['ACCEPT']);
    const s = load();
    const drafts = buildDrafts(sheets, s.matches, s.jobs, now, s.links);
    const ready = drafts.filter((d) => d.order);
    const unmatched = drafts.length - ready.length;

    const results = ready.length ? await sup.placeOrders(ready.map((d) => d.order!)) : [];
    const byCode = new Map(results.map((r) => [r.code, r]));
    const ordered: string[] = [];
    update((st) => {
      for (const d of drafts) {
        const r = d.order ? byCode.get(d.order.code) : undefined;
        const job: Job = { ...d.job };
        if (r?.ok) {
          Object.assign(job, { state: 'ordered', orderKey: r.orderKey, supplierOrderCode: r.supplierOrderCode, message: undefined });
          ordered.push(job.box);
        } else if (r) {
          job.state = /중복/.test(r.message) ? 'check' : r.unknown ? 'check' : 'failed';
          job.message = r.unknown ? '거래처가 접수됐는지 확인하지 못했어요 — 거래처 사이트에서 확인해 주세요' : r.message;
        } else if (d.order) {
          job.state = 'failed';
          job.message = '거래처가 결과를 돌려주지 않았어요';
        }
        st.jobs[job.box] = job;
      }
    });

    // 금액은 거래처 결제 대기에서 읽는다
    if (ordered.length) {
      const st = load();
      const keys = ordered.map((b) => st.jobs[b].orderKey!).filter(Boolean);
      const amounts = await sup.pendingAmount(keys).catch(() => keys.map(() => null));
      update((x) => ordered.forEach((b, i) => (x.jobs[b].amount = amounts[i] ?? undefined)));
      // 거래처에 넣은 주문은 쿠팡에서 상품준비중으로 — 고객 단순 취소를 막고 송장을 받을 수 있게
      const acked = await acknowledgeWing(ordered).catch(() => [] as string[]);
      if (acked.length < ordered.length) note(`쿠팡 상품준비중 처리: ${acked.length}/${ordered.length}건 (나머지는 송장 입력 때 다시 시도)`);
    }

    const failed = drafts.filter((d) => d.order && !byCode.get(d.order.code)?.ok).length;
    note(`[${trigger}] 발주 ${ordered.length}건${failed ? ` · 실패 ${failed}건` : ''}${unmatched ? ` · 상품 연결 필요 ${unmatched}건` : ''}${!drafts.length ? ' (새 주문 없음)' : ''}`);

    let paid = null as Awaited<ReturnType<typeof payNow>> | null;
    if (load().settings.payMode === 'auto') paid = await payNow(trigger, null);
    return { ordered: ordered.length, failed, unmatched, paid };
  });
}

/** 결제 대기 발주를 예치금으로 결제. expected가 있으면(확인 버튼) 화면에 보인 금액과 같을 때만 */
async function payNow(trigger: string, expected: number | null) {
  const sup = supplier();
  if (!sup) throw new Error('어드민플러스 연결이 없어요');
  const s = load();
  const jobs = Object.values(s.jobs).filter((j) => j.state === 'ordered' && j.orderKey);
  if (!jobs.length) return { paid: 0, total: 0 };
  const amounts = await sup.pendingAmount(jobs.map((j) => j.orderKey!));
  const payable = jobs.filter((_, i) => amounts[i] != null);
  const total = payable.reduce((a, j) => a + (amounts[jobs.indexOf(j)] ?? 0), 0);
  if (expected != null && expected !== total) throw new Error(`결제 금액이 바뀌었어요(화면 ${expected.toLocaleString()}원 / 지금 ${total.toLocaleString()}원). 새로고침 후 다시 확인해 주세요.`);

  if (expected == null) {
    const today = kstNow().date;
    const spent = Object.values(s.jobs).filter((j) => j.paidAt && kstNow(new Date(j.paidAt)).date === today).reduce((a, j) => a + (j.amount ?? 0), 0);
    if (spent + total > s.settings.dailyCap) {
      note(`[${trigger}] 자동 결제 멈춤: 오늘 ${spent.toLocaleString()}원 + ${total.toLocaleString()}원이 하루 한도 ${s.settings.dailyCap.toLocaleString()}원을 넘어요. 화면에서 확인 후 결제해 주세요.`);
      return { paid: 0, total, stopped: true };
    }
  }
  const balance = await sup.balance();
  if (balance != null && balance < total) {
    note(`[${trigger}] 결제 못 함: 예치금 ${balance.toLocaleString()}원 < 결제 ${total.toLocaleString()}원. 예치금을 충전해 주세요.`);
    throw new Error(`예치금이 부족해요 (잔액 ${balance.toLocaleString()}원 / 필요 ${total.toLocaleString()}원)`);
  }
  await sup.payWithDeposit(
    payable.map((j) => j.orderKey!),
    total,
  );
  const at = new Date().toISOString();
  update((x) => {
    for (const j of payable) {
      const i = jobs.indexOf(j);
      Object.assign(x.jobs[j.box], { state: 'paid', paidAt: at, amount: amounts[i] ?? j.amount, updated: at });
    }
  });
  note(`[${trigger}] 예치금 결제 ${payable.length}건 · ${total.toLocaleString()}원`);
  return { paid: payable.length, total };
}

export const payWaiting = (expected: number) => exclusive('결제', () => payNow('결제 버튼', expected));

/** 송장: 결제된 발주의 운송장을 거래처에서 받아 쿠팡에 입력 */
export function runInvoice(trigger = '버튼') {
  return exclusive('송장 입력', async () => {
    const sup = supplier();
    if (!sup) throw new Error('어드민플러스 연결이 없어요');
    if (!wingConfigured()) throw new Error('쿠팡 윙 Open API 키가 없어요');
    const s = load();
    const jobs = Object.values(s.jobs).filter((j) => j.state === 'paid');
    if (!jobs.length) {
      note(`[${trigger}] 송장 입력: 기다리는 주문 없음`);
      return { uploaded: 0, waiting: 0, failed: 0 };
    }
    const tracks = await sup.trackings(jobs.map((j) => j.box));
    const items = [];
    const ready = new Map<string, { courier: string; invoice: string }>();
    for (const j of jobs) {
      const t = tracks.find((x) => x.code === j.box && x.invoice);
      if (!t) continue;
      const code = courierCode(t.courier);
      if (!code) {
        update((x) => Object.assign(x.jobs[j.box], { state: 'check', message: `쿠팡에 없는 택배사예요: ${t.courier} (${t.invoice}) — 직접 입력해 주세요` }));
        continue;
      }
      ready.set(j.box, { courier: t.courier, invoice: t.invoice });
      for (const it of j.items) items.push({ shipmentBoxId: j.box, orderId: j.orderId, vendorItemId: it.vendorItemId, deliveryCompanyCode: code, invoiceNumber: t.invoice, accept: false });
    }
    // 발주 때 상품준비중 처리가 안 된 상자가 있을 수 있어 한 번 더 (이미 된 상자는 쿠팡이 실패로 돌려줄 뿐)
    if (ready.size) await acknowledgeWing([...ready.keys()]).catch(() => []);
    const boxes = items.length ? await uploadWingInvoices(items) : [];
    let uploaded = 0;
    let failed = 0;
    const at = new Date().toISOString();
    update((x) => {
      for (const b of boxes) {
        const r = ready.get(b.shipmentBoxId)!;
        if (b.ok) {
          uploaded++;
          Object.assign(x.jobs[b.shipmentBoxId], { state: 'invoiced', courier: r.courier, invoice: r.invoice, message: undefined, updated: at });
        } else {
          failed++;
          Object.assign(x.jobs[b.shipmentBoxId], { courier: r.courier, invoice: r.invoice, message: `쿠팡 송장 입력 실패: ${b.message}`, updated: at });
        }
      }
    });
    const waiting = jobs.length - ready.size;
    note(`[${trigger}] 송장 입력 ${uploaded}건${failed ? ` · 실패 ${failed}건` : ''}${waiting ? ` · 아직 운송장 없음 ${waiting}건` : ''}`);
    return { uploaded, waiting, failed };
  });
}

/** 상태 'check'·'failed' 건을 다시 발주 대상으로 (사용자가 거래처에서 확인한 뒤) */
export function resetJob(box: string, state: 'failed' | 'paid' | 'invoiced') {
  update((s) => {
    if (s.jobs[box]) Object.assign(s.jobs[box], { state, message: undefined, updated: new Date().toISOString() });
  });
}

/* ---------- 예약 러너 ---------- */
let started = false;
export function startAutoOrderRunner() {
  if (started) return;
  started = true;
  const tick = async () => {
    if (running) return;
    const s = load();
    for (const { kind, slot } of dueSlots(s.settings, s.lastRun)) {
      update((x) => (x.lastRun[slot] = kstNow().date));
      try {
        if (kind === 'order') await runOrder(`예약 ${slot.split('@')[1]}`);
        else await runInvoice(`예약 ${slot.split('@')[1]}`);
      } catch (err) {
        note(`[예약 ${slot.split('@')[1]}] 실패: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
  setTimeout(tick, 20_000);
  setInterval(tick, 60_000).unref?.();
}
