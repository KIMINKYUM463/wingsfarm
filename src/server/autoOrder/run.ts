/**
 * 반자동 발주·송장 실행기.
 * 자동: 쿠팡 결제완료 주문 모으기 → 상품준비중 처리 → (사람이 올린) 송장 엑셀로 쿠팡 송장 입력.
 * 사람: 윙 주문 엑셀을 어드민플러스에 올리기·예치금 결제·송장 엑셀 받기 (어드민플러스가 비공식 자동 접근을 금지).
 * 설정·진행 기록은 .data/auto-order.json — 받는 분 정보는 저장하지 않는다.
 * 예약은 1분마다 도는 러너(src/instrumentation.ts)가 처리한다. PC·서버가 꺼져 있었으면 켜진 뒤 밀린 예약을 돌린다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { courierCode, phoneKey, pickJob, DEFAULT_SETTINGS, dueSlots, jobsFromSheets, kstNow, type AutoSettings, type Job, type TrackingRow } from '../../lib/autoOrder.ts';
import { acknowledgeWing, getWingSheets, uploadWingInvoices, wingConfigured } from '../../lib/server/coupangWing.ts';

type Store = {
  settings: AutoSettings;
  jobs: Record<string, Job>;
  log: { at: string; text: string }[];
  lastRun: Record<string, string>;
};

const FILE = path.join(process.cwd(), '.data', 'auto-order.json');
const KEEP_DAYS = 30;

function load(): Store {
  const empty: Store = { settings: { ...DEFAULT_SETTINGS }, jobs: {}, log: [], lastRun: {} };
  if (!existsSync(FILE)) return empty;
  try {
    const s = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Store>;
    const settings = { ...DEFAULT_SETTINGS, ...s.settings };
    if (!Array.isArray(settings.orderTimes)) settings.orderTimes = DEFAULT_SETTINGS.orderTimes;
    // 예전 '엑셀 받음' 상태는 운송장 대기로
    for (const j of Object.values(s.jobs ?? {})) if (!['new', 'invoiced', 'check'].includes(j.state)) j.state = 'new';
    return { ...empty, ...s, settings };
  } catch {
    return empty;
  }
}
function save(s: Store) {
  mkdirSync(path.dirname(FILE), { recursive: true });
  const cut = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString();
  for (const [k, j] of Object.entries(s.jobs)) if (j.updated < cut) delete s.jobs[k];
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

export function autoStatus() {
  const s = load();
  const jobs = Object.values(s.jobs).sort((a, b) => b.at.localeCompare(a.at));
  const count = (st: Job['state']) => jobs.filter((j) => j.state === st).length;
  return {
    coupang: wingConfigured(),
    settings: s.settings,
    counts: { new: count('new'), check: count('check') },
    jobs: jobs.slice(0, 300),
    log: s.log.slice(-80).reverse(),
    running,
  };
}

export function saveSettings(patch: Partial<AutoSettings>) {
  return update((s) => {
    const next = { ...s.settings, ...patch };
    next.orderTimes = [...new Set((next.orderTimes ?? []).filter((t) => /^\d\d:\d\d$/.test(t)))].sort();
    // 예약을 새로 켠 날 이미 지난 시각은 오늘 돈 것으로 친다 — 켜자마자 갑자기 돌지 않게
    if (next.orderOn && !s.settings.orderOn) for (const t of next.orderTimes) s.lastRun[`order@${t}`] = kstNow().date;
    s.settings = next;
    return next;
  });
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
const needCoupang = () => {
  if (!wingConfigured()) throw new Error('설정 → 연결 상태에서 쿠팡 윙 Open API 키를 먼저 넣어 주세요.');
};

/** 최근 7일 결제완료 주문을 모아 상품준비중으로 바꾸고 '새 주문'으로 기록한다 */
async function collect(trigger: string) {
  const now = new Date().toISOString();
  const sheets = await getWingSheets(dayAgo(7), kstNow().date, ['ACCEPT']);
  const fresh = jobsFromSheets(sheets, now).filter((j) => !load().jobs[j.box]);
  if (fresh.length) {
    update((s) => fresh.forEach((j) => (s.jobs[j.box] = j)));
    // 상품준비중이면 고객 단순 취소가 막히고 송장을 넣을 수 있다. 실패한 상자는 송장 입력 때 다시 시도
    const acked = await acknowledgeWing(fresh.map((j) => j.box)).catch(() => [] as string[]);
    if (acked.length < fresh.length) note(`쿠팡 상품준비중 처리 ${acked.length}/${fresh.length}건 (나머지는 송장 입력 때 다시 시도)`);
  }
  note(`[${trigger}] 새 주문 ${fresh.length}건 모음`);
  return fresh.length;
}

export const runCollect = (trigger = '버튼') =>
  exclusive('주문 모으기', async () => {
    needCoupang();
    return { added: await collect(trigger) };
  });

/** 어드민플러스 송장 엑셀에서 읽은 운송장 → 쿠팡 송장 입력 */
export const applyTrackings = (rows: TrackingRow[]) =>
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
    update((x) => {
      for (const j of open) if (!x.jobs[j.box]) x.jobs[j.box] = j;
    });
    const s = load();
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
        if (j.state !== 'invoiced') update((x) => Object.assign(x.jobs[j.box], { state: 'invoiced', courier: r.courier, invoice: r.invoice, message: '쿠팡에서 이미 출고 처리된 주문', updated: at }));
        continue;
      }
      const code = courierCode(r.courier);
      if (!code) {
        update((x) => Object.assign(x.jobs[r.box], { state: 'check', courier: r.courier, invoice: r.invoice, message: `쿠팡에 없는 택배사예요: ${r.courier || '(빈칸)'} — 윙에서 직접 입력해 주세요`, updated: at }));
        continue;
      }
      ready.set(r.box, r);
      for (const it of j.items) items.push({ shipmentBoxId: r.box, orderId: j.orderId, vendorItemId: it.vendorItemId, deliveryCompanyCode: code, invoiceNumber: r.invoice, accept: true });
    }
    const boxes = items.length ? await uploadWingInvoices(items) : [];
    let uploaded = 0;
    let failed = 0;
    update((x) => {
      for (const b of boxes) {
        const r = ready.get(b.shipmentBoxId)!;
        if (b.ok) uploaded++;
        else failed++;
        Object.assign(x.jobs[b.shipmentBoxId], b.ok ? { state: 'invoiced', courier: r.courier, invoice: r.invoice, message: undefined, updated: at } : { state: 'check', courier: r.courier, invoice: r.invoice, message: `쿠팡 송장 입력 실패: ${b.message}`, updated: at });
      }
    });
    note(`송장 엑셀: 쿠팡 입력 ${uploaded}건${failed ? ` · 실패 ${failed}건` : ''}${skipped ? ` · 이미 입력 ${skipped}건` : ''}${unknown ? ` · 이미 끝났거나 30일 지난 주문 ${unknown}건 건너뜀` : ''}`);
    return { uploaded, failed, skipped, unknown };
  });

/** 확인 필요 건을 다시 엑셀 받기 전으로 / 완료로 */
export function resetJob(box: string, state: 'new' | 'invoiced') {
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
    for (const slot of dueSlots(load().settings, load().lastRun)) {
      update((x) => (x.lastRun[slot] = kstNow().date));
      try {
        await runCollect(`예약 ${slot.split('@')[1]}`);
      } catch (err) {
        note(`[예약 ${slot.split('@')[1]}] 실패: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
  setTimeout(tick, 20_000);
  setInterval(tick, 60_000).unref?.();
}
