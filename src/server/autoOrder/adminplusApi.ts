/**
 * 어드민플러스 OPEN API (https://api.adminplus.co.kr/docs/seller.html).
 * 거래처 사이트 → OPEN API → 키발급에서 받은 client_id·client_secret으로 토큰(30일)을 받아 쓴다.
 * 주문 등록 → 결제 접수(예치금) → 주문 조회로 운송장을 받는다.
 */
import type { PlaceOrder, PlaceResult, Supplier, SupplierProduct, Tracking } from './types.ts';

const BASE = 'https://api.adminplus.co.kr';

export const adminplusApiConfigured = () => Boolean(process.env.ADMINPLUS_CLIENT_ID?.trim() && process.env.ADMINPLUS_CLIENT_SECRET?.trim());

let token: { value: string; until: number; id: string } | null = null;

async function accessToken() {
  const id = process.env.ADMINPLUS_CLIENT_ID!.trim();
  if (token && token.id === id && token.until > Date.now()) return token.value;
  const res = await fetch(`${BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: process.env.ADMINPLUS_CLIENT_SECRET!.trim() }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; message?: string; data?: { access_token?: string; expires_in?: number } };
  if (!res.ok || !json.data?.access_token) throw new Error(`어드민플러스 로그인 실패: ${json.message ?? res.status} (client_id·secret 확인)`);
  // 만료 하루 전에 새로 받는다
  token = { value: json.data.access_token, until: Date.now() + Math.max(60, (json.data.expires_in ?? 86400) - 86400) * 1000, id };
  return token.value;
}

type Envelope<T> = { success?: boolean; message?: string; data?: T & { errors?: { customer_order_code?: string; message?: string }[] } };

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as Envelope<T>;
  if (!res.ok || json.success === false) {
    const detail = json.data?.errors?.map((e) => `${e.customer_order_code ?? ''} ${e.message ?? ''}`.trim()).join(', ');
    if (res.status === 403) throw new Error('어드민플러스가 권한이 없다고 해요(스코프 또는 IP 화이트리스트 확인)');
    throw new Error(`어드민플러스 오류(${res.status}): ${json.message ?? ''}${detail ? ` — ${detail}` : ''}`);
  }
  return json.data as T;
}

type ApiProduct = { product_code: number; name: string; price: number; image?: string; stock?: string | number; status?: string; option?: { option_code: number; option_name: string; stock?: string | number }[] };

type ApiOrder = {
  order_code: string;
  order_producs?: { customer_order_code: string; status: string; shipping_company?: string; tracking_number?: string }[];
};

export const adminplusApi: Supplier = {
  kind: 'api',

  async searchProducts(q: string): Promise<SupplierProduct[]> {
    const data = await call<{ items: ApiProduct[] }>('GET', `/v1/seller/products?limit=100&status=active${q ? `&product_name=${encodeURIComponent(q)}` : ''}`);
    return data.items.flatMap((p) =>
      p.option?.length
        ? p.option.map((o) => ({ code: String(p.product_code), optionCode: String(o.option_code), name: p.name, option: o.option_name, price: p.price, image: p.image, soldout: o.stock === 'soldout' }))
        : [{ code: String(p.product_code), optionCode: '', name: p.name, option: '', price: p.price, image: p.image, soldout: p.stock === 'soldout' }],
    );
  },

  async placeOrders(orders: PlaceOrder[]): Promise<PlaceResult[]> {
    const out: PlaceResult[] = [];
    for (let i = 0; i < orders.length; i += 100) {
      const batch = orders.slice(i, i + 100);
      const data = await call<{ results?: { customer_order_code: string; result: string; order_key?: string; adminplus_order_code?: string; message?: string }[] }>('POST', '/v1/seller/orders', {
        partial: true,
        orders: batch.map((o) => ({
          customer_order_code: o.code,
          receiver_name: o.receiver.name,
          receiver_hp: o.receiver.phone,
          receiver_tel: o.receiver.phone,
          receiver_zipcode: o.receiver.zip,
          receiver_addr1: o.receiver.addr1,
          receiver_addr2: o.receiver.addr2,
          delivery_msg: o.message,
          items: o.items.map((it) => ({ product_code: Number(it.code), ...(it.optionCode ? { option_code: Number(it.optionCode) } : {}), qty: it.qty })),
        })),
      });
      for (const r of data.results ?? []) {
        out.push(
          r.result === 'registered'
            ? { code: r.customer_order_code, ok: true, orderKey: r.order_key ?? '', supplierOrderCode: r.adminplus_order_code ?? '' }
            : { code: r.customer_order_code, ok: false, unknown: r.result === 'unknown', message: r.message ?? r.result },
        );
      }
    }
    return out;
  },

  async pendingAmount(orderKeys: string[]) {
    const amounts = new Map<string, number>();
    let cursor = '';
    for (let page = 0; page < 20; page++) {
      const data = await call<{ datas: { order_key: string; total_amount: number }[]; next_cursor?: number | null; has_more?: boolean }>('GET', `/v1/seller/payments/pending?limit=500${cursor ? `&cursor=${cursor}` : ''}`);
      for (const d of data.datas) amounts.set(d.order_key, d.total_amount);
      if (!data.has_more || data.next_cursor == null) break;
      cursor = String(data.next_cursor);
    }
    return orderKeys.map((k) => amounts.get(k) ?? null);
  },

  async payWithDeposit(orderKeys: string[], total: number) {
    // 결제 접수는 한 번에 주문키 20개까지 — 나눠 낼 때는 각 묶음 금액을 따로 구한다
    const amounts = await this.pendingAmount(orderKeys);
    if (amounts.some((a) => a == null)) throw new Error('결제 대기 목록에 없는 주문이 있어요(이미 결제됐거나 삭제됨)');
    const sum = (amounts as number[]).reduce((a, b) => a + b, 0);
    if (sum !== total) throw new Error(`결제 금액이 바뀌었어요(화면 ${total.toLocaleString()}원 / 거래처 ${sum.toLocaleString()}원). 다시 확인해 주세요.`);
    const keys: string[] = [];
    for (let i = 0; i < orderKeys.length; i += 20) {
      const part = orderKeys.slice(i, i + 20);
      const amount = (amounts.slice(i, i + 20) as number[]).reduce((a, b) => a + b, 0);
      const data = await call<{ payment_key: string }>('POST', '/v1/seller/payments', { order_key: part, payments: [{ method: 'deposit', amount }, { method: 'point', amount: 0 }] });
      keys.push(data.payment_key);
    }
    return keys.join(',');
  },

  async trackings(codes: string[]): Promise<Tracking[]> {
    const out: Tracking[] = [];
    for (const code of codes) {
      const data = await call<{ orders: ApiOrder[] }>('GET', `/v1/seller/orders?customer_order_code=${encodeURIComponent(code)}`);
      for (const o of data.orders) {
        for (const p of o.order_producs ?? []) {
          if (p.customer_order_code !== code) continue;
          out.push({ code, status: p.status, courier: p.shipping_company ?? '', invoice: p.tracking_number ?? '' });
        }
      }
    }
    return out;
  },

  async balance() {
    // balance.read 스코프가 없으면 잔액만 못 보여 줄 뿐 자동화는 계속한다
    try {
      const data = await call<{ deposit_balance?: number }>('GET', '/v1/seller/balance');
      return typeof data.deposit_balance === 'number' ? data.deposit_balance : null;
    } catch {
      return null;
    }
  },
};
