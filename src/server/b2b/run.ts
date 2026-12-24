/**
 * 턴업팜 B2B 발주 장부 — 모든 수강생이 함께 쓰는 한 파일 (PC: .data/b2b.json, Vercel: Supabase b2b.json).
 * 수강생: 쿠팡 주문을 턴업 상품과 연결해 발주 → 입금. 운영자: 입금 확인 → 어드민플러스 발주 엑셀 → 송장 엑셀을 올리면 수강생별 쿠팡에 입력.
 * 받는 분 정보는 저장하지 않는다 — 발주 엑셀은 그때마다 각 수강생의 쿠팡에서 다시 읽어 만든다.
 */
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { findOption, isIsland, shippingFee, type B2bItem, type B2bOrder, type B2bStatus } from '../../lib/b2b/order.ts';
import { kstNow, type TrackingRow } from '../../lib/autoOrder.ts';
import { createSupabaseStorage, supabaseConfig } from '../lever/supabaseStorage.ts';
import { asAccount, listAccounts } from '@/server/member/accounts';
import { memberId, membersOn } from '@/server/member/context';
import { localStore, remoteStore, unavailableStore, type StoreBackend } from '../autoOrder/store.ts';
import { applyTrackings, autoStatus, markB2b, orderSheet } from '../autoOrder/run.ts';
import { getWingSheets, wingConfigured } from '../../lib/server/coupangWing.ts';

type Store = {
  settings: { bank: string };
  /** 회원 → 쿠팡 옵션 id → 턴업 옵션 열쇠 */
  links: Record<string, Record<string, string>>;
  /** 회원 → 입금자명 */
  payers: Record<string, string>;
  orders: Record<string, B2bOrder>;
  log: { at: string; text: string }[];
};

const remoteConfig = process.env.VERCEL ? supabaseConfig() : null;
let backend: StoreBackend | null = null;
const open = () =>
  (backend ??= remoteConfig
    ? remoteStore(createSupabaseStorage(remoteConfig), Date.now, '', 'b2b')
    : process.env.VERCEL
      ? unavailableStore
      : localStore(path.join(process.cwd(), '.data', 'b2b.json')));

function parse(text: string | null): Store {
  const empty: Store = { settings: { bank: '' }, links: {}, payers: {}, orders: {}, log: [] };
  try {
    return text ? { ...empty, ...(JSON.parse(text) as Partial<Store>) } : empty;
  } catch {
    return empty;
  }
}

async function read() {
  const t = open().read();
  return parse(t instanceof Promise ? await t : t);
}

/** 읽기-고치기-쓰기. 여러 서버가 같이 쓰는 저장소면 잠금을 쥐고 (조금 기다려 본다) */
async function edit<T>(fn: (s: Store) => T): Promise<T> {
  const b = open();
  let unlock: (() => Promise<void>) | null = null;
  if (b.lock) {
    for (let i = 0; i < 10 && !(unlock = await b.lock()); i++) await new Promise((r) => setTimeout(r, 500));
    if (!unlock) throw new Error('다른 발주를 처리하는 중이에요. 잠시 뒤 다시 눌러 주세요.');
  }
  try {
    // 로컬은 await 없이 읽고 써서 다른 요청이 끼어들지 않게
    const t = b.read();
    const s = parse(t instanceof Promise ? await t : t);
    const r = fn(s);
    const cut = new Date(Date.now() - 90 * 86400_000).toISOString();
    for (const [k, o] of Object.entries(s.orders)) if (o.updated < cut && (o.status === 'done' || o.status === 'cancel')) delete s.orders[k];
    s.log = s.log.slice(-300);
    const w = b.write(JSON.stringify(s, null, 1));
    if (w) await w;
    return r;
  } finally {
    await unlock?.().catch(() => {});
  }
}

const now = () => new Date().toISOString();
const note = (s: Store, text: string) => s.log.push({ at: now(), text });
const me = () => memberId() ?? '';
const live = (o: B2bOrder) => o.status !== 'cancel';

/** 그 회원의 키·저장소로 (혼자 쓰기면 그대로) */
async function asMemberId<T>(id: string, fn: () => Promise<T>): Promise<T> {
  if (!membersOn()) return fn();
  const a = (await listAccounts()).find((x) => x.id === id);
  if (!a) throw new Error('탈퇴했거나 없는 수강생이에요.');
  return asAccount(a, fn);
}

/* ---------- 수강생 ---------- */

export async function b2bMine() {
  const s = await read();
  const id = me();
  return {
    bank: s.settings.bank,
    payer: s.payers[id] ?? '',
    links: s.links[id] ?? {},
    orders: Object.values(s.orders).filter((o) => o.member === id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200),
  };
}

export const savePayer = (name: string) => edit((s) => void (s.payers[me()] = name.trim().slice(0, 30)));

export const saveLink = (vendorItemId: string, key: string) =>
  edit((s) => {
    const mine = (s.links[me()] ??= {});
    if (findOption(key)) mine[vendorItemId] = key;
    else delete mine[vendorItemId];
  });

/** 아직 발주 안 한 쿠팡 주문 중 턴업 상품이 모두 연결된 것을 발주(입금 대기)로 */
export async function submitB2b() {
  if (!wingConfigured()) throw new Error('설정 → 연결 상태에서 쿠팡 윙 Open API 키를 먼저 넣어 주세요.');
  const id = me();
  const saved = await read();
  const payer = saved.payers[id] ?? '';
  if (!payer) throw new Error('입금자명을 먼저 적어 주세요.');
  const links = saved.links[id] ?? {};
  const jobs = (await autoStatus()).jobs.filter((j) => j.state === 'new' && !j.sentAt && !j.b2b && !j.hidden);
  const ready = jobs.filter((j) => j.items.every((it) => findOption(links[it.vendorItemId])));
  if (!ready.length) return { count: 0, total: 0, unlinked: jobs.length };
  // 쿠팡에서 아직 살아 있는 주문인지, 제주·도서산간인지 (주소는 저장하지 않는다)
  const day = (n: number) => kstNow(new Date(Date.now() - n * 86400_000)).date;
  const sheets = await getWingSheets(day(30), kstNow().date, ['ACCEPT', 'INSTRUCT']);
  const island = new Map(sheets.map((sh) => [String(sh.shipmentBoxId ?? sh.orderId), isIsland(`${sh.receiver?.addr1 ?? ''} ${sh.receiver?.addr2 ?? ''}`)]));
  const at = now();
  const made = await edit((s) => {
    const taken = new Set(Object.values(s.orders).filter(live).map((o) => o.box));
    const out: B2bOrder[] = [];
    for (const j of ready) {
      if (taken.has(j.box) || !island.has(j.box)) continue;
      const items: B2bItem[] = j.items.map((it) => {
        const o = findOption(links[it.vendorItemId])!;
        return { vendorItemId: it.vendorItemId, coupang: it.name, qty: it.qty, option: o.key, product: o.product, optionName: o.name, price: o.price, free: o.free };
      });
      const goods = items.reduce((n, it) => n + it.price * it.qty, 0);
      const shipping = shippingFee(items, island.get(j.box)!);
      const order: B2bOrder = { id: `TF-${at.slice(2, 10).replace(/-/g, '')}-${randomBytes(3).toString('hex')}`, member: id, payer, box: j.box, orderId: j.orderId, items, goods, shipping, total: goods + shipping, status: 'wait', at, updated: at };
      s.orders[order.id] = order;
      out.push(order);
    }
    if (out.length) note(s, `${payer} 발주 ${out.length}건 · ${out.reduce((n, o) => n + o.total, 0).toLocaleString('ko-KR')}원`);
    return out;
  });
  for (const o of made) await markB2b([o.box], o.id);
  return { count: made.length, total: made.reduce((n, o) => n + o.total, 0), unlinked: jobs.length - ready.length };
}

/** 입금 전 발주 취소 (수강생 본인) */
export async function cancelMine(orderId: string) {
  const box = await edit((s) => {
    const o = s.orders[orderId];
    if (!o || o.member !== me()) throw new Error('없는 발주예요.');
    if (o.status !== 'wait') throw new Error('입금 확인이 끝난 발주는 턴업에 문의해 주세요.');
    Object.assign(o, { status: 'cancel', updated: now() });
    return o.box;
  });
  await markB2b([box]);
}

/* ---------- 운영자 ---------- */

export async function b2bAll() {
  const s = await read();
  const orders = Object.values(s.orders).sort((a, b) => b.at.localeCompare(a.at));
  const count = (st: B2bStatus) => orders.filter((o) => o.status === st).length;
  return { bank: s.settings.bank, orders: orders.slice(0, 1000), counts: { wait: count('wait'), paid: count('paid'), sent: count('sent') }, log: s.log.slice(-80).reverse() };
}

export const saveBank = (bank: string) => edit((s) => void (s.settings.bank = bank.slice(0, 300)));

/** 입금 확인(paid) / 되돌리기(wait) */
export const markPaid = (ids: string[], paid: boolean) =>
  edit((s) => {
    for (const id of ids) {
      const o = s.orders[id];
      if (o && o.status === (paid ? 'wait' : 'paid')) Object.assign(o, { status: paid ? 'paid' : 'wait', updated: now() });
    }
    note(s, `입금 ${paid ? '확인' : '확인 취소'} ${ids.length}건`);
  });

/** 어드민플러스에 넣기 전 발주 취소 */
export async function cancelOrder(orderId: string) {
  const o = await edit((s) => {
    const x = s.orders[orderId];
    if (!x || (x.status !== 'wait' && x.status !== 'paid')) throw new Error('어드민플러스에 넣기 전 발주만 취소할 수 있어요.');
    Object.assign(x, { status: 'cancel', updated: now() });
    note(s, `${x.payer} 발주 ${x.id} 취소`);
    return x;
  });
  await asMemberId(o.member, () => markB2b([o.box])).catch(() => {});
}

const byMember = (orders: B2bOrder[]) => Map.groupBy(orders, (o) => o.member);

/** 입금 확인된 발주 → 어드민플러스 발주 엑셀 행. 수강생마다 그 사람의 쿠팡에서 받는 분을 다시 읽는다 */
export async function b2bSheet() {
  const paid = Object.values((await read()).orders).filter((o) => o.status === 'paid');
  const rows: string[][] = [];
  const sent: string[] = [];
  const errors: string[] = [];
  for (const [member, list] of byMember(paid)) {
    const names = Object.fromEntries(list.flatMap((o) => o.items.map((it) => [it.vendorItemId, [it.product, it.optionName] as [string, string]])));
    try {
      const sheet = await asMemberId(member, () => orderSheet(list.map((o) => o.box), names));
      const found = new Set(sheet.rows.slice(1).map((r) => r[0]));
      if (!rows.length) rows.push(sheet.rows[0]);
      rows.push(...sheet.rows.slice(1));
      for (const o of list) if (found.has(o.box)) sent.push(o.id);
      const missing = list.length - list.filter((o) => found.has(o.box)).length;
      if (missing) errors.push(`${list[0].payer}: 쿠팡에서 찾지 못한 주문 ${missing}건`);
    } catch (err) {
      errors.push(`${list[0].payer}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (sent.length || errors.length)
    await edit((s) => {
      const at = now();
      for (const id of sent) Object.assign(s.orders[id], { status: 'sent', message: undefined, updated: at });
      for (const o of paid) if (!sent.includes(o.id) && s.orders[o.id]) s.orders[o.id].message = '발주 엑셀에 못 넣었어요. 수강생의 쿠팡 주문 상태를 확인해 주세요.';
      note(s, `어드민플러스 발주 엑셀 ${sent.length}건${errors.length ? ` · 문제 ${errors.length}건` : ''}`);
    });
  return { rows, count: sent.length, errors };
}

/** 어드민플러스 송장 엑셀 → 거래처 주문번호(= 쿠팡 묶음배송번호)로 수강생을 찾아 각자 쿠팡에 입력 */
export async function b2bTracking(rows: TrackingRow[]) {
  const orders = Object.values((await read()).orders).filter((o) => o.status === 'sent' || o.status === 'paid');
  const byBox = new Map(orders.map((o) => [o.box, o]));
  const mine = rows.filter((r) => byBox.has(r.box));
  const result = { done: 0, failed: 0, unknown: rows.length - mine.length, errors: [] as string[] };
  const updates: Record<string, Partial<B2bOrder>> = {};
  for (const [member, list] of Map.groupBy(mine, (r) => byBox.get(r.box)!.member)) {
    try {
      const jobs = await asMemberId(member, async () => {
        await applyTrackings(list);
        return (await autoStatus()).jobs;
      });
      for (const r of list) {
        const o = byBox.get(r.box)!;
        const j = jobs.find((x) => x.box === r.box);
        if (j?.state === 'invoiced') {
          result.done++;
          updates[o.id] = { status: 'done', courier: j.courier, invoice: j.invoice, message: undefined };
        } else {
          result.failed++;
          updates[o.id] = { courier: r.courier, invoice: r.invoice, message: j?.message ?? '쿠팡 송장 입력을 확인해 주세요.' };
        }
      }
    } catch (err) {
      result.failed += list.length;
      result.errors.push(`${byBox.get(list[0].box)!.payer}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  await edit((s) => {
    const at = now();
    for (const [id, u] of Object.entries(updates)) if (s.orders[id]) Object.assign(s.orders[id], u, { updated: at });
    note(s, `송장 엑셀: 쿠팡 입력 ${result.done}건${result.failed ? ` · 실패 ${result.failed}건` : ''}${result.unknown ? ` · 턴업 발주가 아닌 줄 ${result.unknown}건` : ''}`);
  });
  return result;
}
