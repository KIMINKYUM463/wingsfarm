/**
 * 턴업팜 연동 끝까지 시험 — 가짜 쿠팡 윙·가짜 포털(fetch 바꿔치기)로 실제 코드를 돌린다.
 * 쿠팡 주문 모으기 → 턴업 발주 → (관리자가 송장 등록) → 쿠팡 송장 입력, 그리고 실패·취소·중복·미연결.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.chdir(mkdtempSync(path.join(tmpdir(), 'turnup-e2e-')));
Object.assign(process.env, { COUPANG_VENDOR_ID: 'A00', COUPANG_ACCESS_KEY: 'ak', COUPANG_SECRET_KEY: 'sk', TURNUP_LOGIN: 'student', TURNUP_PASSWORD: 'pw' });
delete process.env.VERCEL;
delete process.env.MEMBERS;

type Box = { box: string; status: 'ACCEPT' | 'INSTRUCT' | 'DEPARTURE'; name: string; option: string; qty: number; phone: string; invoice?: string; courier?: string };
const coupang = new Map<string, Box>();
type PortalOrder = { id: string; status: string; externalId: string; channel: string; source: string; carrier?: string; trackingNo?: string; requestId: string; body: Record<string, unknown>; items: { qty: number }[] };
const portal = { orders: [] as PortalOrder[], mappings: [] as { alias: string; optionId: number }[], phone: /^(01[016789]|050\d)-\d{3,4}-\d{4}$/, logins: 0 };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
  const url = new URL(String(input));
  const body = init.body ? JSON.parse(String(init.body)) : {};
  if (url.host === 'api-gateway.coupang.com') {
    if (url.pathname.endsWith('/ordersheets') && (init.method ?? 'GET') === 'GET') {
      const status = url.searchParams.get('status');
      const data = [...coupang.values()]
        .filter((b) => b.status === status)
        .map((b) => ({
          shipmentBoxId: b.box,
          orderId: `9${b.box}`,
          status: b.status,
          receiver: { name: '홍길동', safeNumber: b.phone, postCode: '05510', addr1: '서울 송파구 올림픽로 300', addr2: '101호' },
          parcelPrintMessage: '문 앞',
          orderItems: [{ vendorItemId: `7${b.box}`, sellerProductName: b.name, sellerProductItemName: b.option, shippingCount: b.qty, cancelCount: 0, holdCountForCancel: 0 }],
        }));
      return json({ data, nextToken: '' });
    }
    if (url.pathname.endsWith('/ordersheets/acknowledgement')) {
      const list = (body.shipmentBoxIds as number[]).map((id) => {
        const b = coupang.get(String(id));
        if (b?.status === 'ACCEPT') b.status = 'INSTRUCT';
        return { shipmentBoxId: id, succeed: Boolean(b) };
      });
      return json({ data: { responseList: list } });
    }
    if (url.pathname.endsWith('/orders/invoices')) {
      const list = (body.orderSheetInvoiceApplyDtos as { shipmentBoxId: number; invoiceNumber: string; deliveryCompanyCode: string }[]).map((d) => {
        const b = coupang.get(String(d.shipmentBoxId))!;
        Object.assign(b, { status: 'DEPARTURE', invoice: d.invoiceNumber, courier: d.deliveryCompanyCode });
        return { shipmentBoxId: d.shipmentBoxId, succeed: true };
      });
      return json({ data: { responseList: list } });
    }
  }
  if (url.host === 'wingsfarm-b2b.vercel.app') {
    if (url.pathname === '/api/login') {
      portal.logins++;
      return body.password === 'pw' ? json({ ok: true }, 200, { 'set-cookie': 'sid=s1; Path=/; HttpOnly' }) : json({ error: '아이디 또는 비밀번호가 틀렸습니다.' }, 401);
    }
    if (!String((init.headers as Record<string, string>)?.cookie ?? '').includes('sid=s1')) return json({ error: '로그인이 필요합니다.' }, 401);
    if (url.pathname === '/api/state')
      return json({
        user: { company: '수강생 테스트' },
        deposit: 0,
        orders: portal.orders,
        mappings: portal.mappings,
        products: [{ id: 'p1', name: '통찜용오징어', options: [{ id: 2379, name: '1kg 7~8미', price: 16000 }] }],
      });
    if (url.pathname === '/api/aliases') {
      portal.mappings.push({ alias: body.alias, optionId: body.optionId });
      return json({ ok: true });
    }
    if (url.pathname === '/api/orders') {
      const o = body.orders[0];
      if (!portal.phone.test(o.phone)) return json({ error: `${o.customerName}: 전화번호는 010-0000-0000 형식이어야 합니다.` }, 400);
      if (typeof o.items[0].optionId !== 'number') return json({ error: '옵션을 찾을 수 없습니다.' }, 400);
      const dup = portal.orders.find((x) => x.requestId === o.requestId);
      if (dup) return json({ orders: [{ id: dup.id }] });
      const made: PortalOrder = { id: `T${portal.orders.length + 1}`, status: '예치금미입금', externalId: o.externalId, channel: o.channel, source: o.source, requestId: o.requestId, body: o, items: o.items };
      portal.orders.push(made);
      return json({ orders: [{ id: made.id }] });
    }
  }
  throw new Error(`예상 못 한 요청: ${init.method ?? 'GET'} ${url}`);
}) as typeof fetch;

let m: typeof import('./run.ts');
let ao: typeof import('../autoOrder/run.ts');
const job = async (box: string) => (await ao.autoStatus()).jobs.find((j) => j.box === box);

before(async () => {
  m = await import('./run.ts');
  ao = await import('../autoOrder/run.ts');
});

test('모으기 → 상품 연결 → 턴업 발주 → 송장 등록 → 쿠팡 송장 입력', async () => {
  coupang.set('1001', { box: '1001', status: 'ACCEPT', name: '통오징어', option: '1박스 900g (7~8미 내외)', qty: 2, phone: '0504-1234-5678' });
  assert.deepEqual(await ao.runCollect('시험'), { added: 1 });
  assert.equal(coupang.get('1001')!.status, 'INSTRUCT', '모으면 상품준비중');

  // 연결 전에는 발주하지 않고 '미연결'로 센다
  assert.deepEqual(await m.submitTurnup(), { count: 0, unlinked: 1, self: 0, failed: 0, errors: [] });
  assert.equal(portal.orders.length, 0);
  assert.match((await job('1001'))!.message ?? '', /상품을 골라/, '진행 상황에 안내');

  await m.saveLink('통오징어 / 1박스 900g (7~8미 내외)', '2379');
  const st = await m.turnupStatus();
  assert.equal(st.configured && st.mappings[0].optionId, 2379, '옵션 번호는 숫자로 저장');

  const r = await m.submitTurnup();
  assert.equal(r.count, 1, r.errors.join());
  const sent = portal.orders[0].body as Record<string, unknown>;
  assert.equal(sent.externalId, '1001');
  assert.equal(sent.phone, '0504-1234-5678', '안심번호 12자리가 잘리지 않고');
  assert.deepEqual(sent.items, [{ optionId: 2379, qty: 2, externalName: '통오징어 / 1박스 900g (7~8미 내외)' }]);
  assert.equal((await job('1001'))!.b2b, 'T1');

  // 다시 돌아도 같은 주문을 두 번 넣지 않는다
  assert.equal((await m.submitTurnup()).count, 0);
  assert.equal(portal.orders.length, 1);

  // 송장 전에는 아무것도 하지 않는다
  assert.deepEqual(await m.syncTurnupTracking(), { uploaded: 0 });

  // 관리자가 포털 '송장 등록'으로 넣은 송장 → 쿠팡에 자동 입력
  Object.assign(portal.orders[0], { status: '배송중', carrier: '롯데택배', trackingNo: '254812345678' });
  const t = await m.syncTurnupTracking();
  assert.equal(t.uploaded, 1);
  assert.deepEqual([coupang.get('1001')!.invoice, coupang.get('1001')!.courier], ['254812345678', 'HYUNDAI']);
  const done = (await job('1001'))!;
  assert.equal(done.state, 'invoiced');
  assert.equal(done.invoice, '254812345678');
});

test('포털이 거절하면 이유를 남기고, 고쳐지면 다음 번에 다시 발주한다', async () => {
  portal.phone = /^01[016789]-\d{3,4}-\d{4}$/; // 지금 포털 (안심번호 거절)
  coupang.set('1002', { box: '1002', status: 'ACCEPT', name: '통오징어', option: '1박스 900g (7~8미 내외)', qty: 1, phone: '0504-9999-0000' });
  await ao.runCollect('시험');
  const r = await m.submitTurnup();
  assert.equal(r.failed, 1);
  const j = (await job('1002'))!;
  assert.equal(j.b2b, undefined);
  assert.match(j.message ?? '', /^턴업팜 발주 실패: 전화번호는 010-0000-0000 형식이어야 합니다\.$/, '받는 분 이름은 남기지 않는다');

  portal.phone = /^(01[016789]|050\d)-\d{3,4}-\d{4}$/; // 포털 수정 후
  assert.equal((await m.submitTurnup()).count, 1);
  const ok = (await job('1002'))!;
  assert.ok(ok.b2b);
  assert.equal(ok.message, undefined, '성공하면 실패 문구가 지워진다');
});

test('포털에서 취소하면 확인 필요로 돌리고 다시 발주하지 않는다', async () => {
  const o = portal.orders.find((x) => x.externalId === '1002')!;
  o.status = '취소';
  await m.syncTurnupTracking();
  const j = (await job('1002'))!;
  assert.equal(j.state, 'check');
  assert.equal(j.b2b, undefined);
  assert.match(j.message ?? '', /취소/);
  const before = portal.orders.length;
  await m.submitTurnup();
  assert.equal(portal.orders.length, before);

  // '운송장 대기로'를 누르면 새 발주로 다시 들어간다 (취소된 옛 주문으로 묶이지 않게)
  await ao.resetJob('1002', 'new');
  assert.equal((await m.submitTurnup()).count, 1);
  assert.equal(portal.orders.length, before + 1);
  assert.equal((await job('1002'))!.b2b, portal.orders.at(-1)!.id);
});

test('직접 소싱 상품은 턴업팜에 발주하지 않고, 턴업 상품을 고르면 다시 발주한다', async () => {
  coupang.set('1003', { box: '1003', status: 'ACCEPT', name: '무우', option: '3kg', qty: 1, phone: '010-1111-2222' });
  await ao.runCollect('시험');
  await m.saveSelf('무우 / 3kg', true);
  const before = portal.orders.length;
  const r = await m.submitTurnup();
  assert.equal(r.self, 1);
  assert.equal(portal.orders.length, before);
  assert.match((await job('1003'))!.message ?? '', /직접 소싱/);
  const st = await m.turnupStatus();
  assert.ok(st.configured && st.self.includes('무우3kg'));

  await m.saveSelf('무우 / 3kg', false);
  await m.saveLink('무우 / 3kg', '2379');
  assert.equal((await m.submitTurnup()).count, 1);
});

test('세션이 끊기면 다시 로그인한다', async () => {
  const n = portal.logins;
  // 포털이 세션을 버린 상황
  const real = globalThis.fetch;
  let first = true;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    if (first && String(input).endsWith('/api/state?products=1')) {
      first = false;
      return json({ error: '로그인이 필요합니다.' }, 401);
    }
    return real(input, init);
  }) as typeof fetch;
  try {
    const st = await m.turnupStatus();
    assert.equal(st.configured && st.user, '수강생 테스트');
    assert.equal(portal.logins, n + 1);
  } finally {
    globalThis.fetch = real;
  }
});
