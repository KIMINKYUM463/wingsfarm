/**
 * 어드민플러스 협력업체 화면(https://{사이트}.adminplus.co.kr/partner-app)을 아이디·비밀번호로 쓰는 방식 — OPEN API 키가 없을 때.
 * 화면이 하는 것과 같은 요청을 서버에서 보낸다: 로그인(login.chk.php) → 공통 엑셀 업로드 → 상품 매칭 → 주문서 생성 → 예치금 결제.
 *
 * ponytail: 지금은 로그인·상품 검색만 된다. 엑셀 업로드·결제·운송장 조회는 로그인한 화면에서
 * 실제 요청 모양을 확인한 뒤 채운다 — 돈이 나가는 요청을 추측으로 보내지 않기 위해.
 */
import type { PlaceOrder, PlaceResult, Supplier, SupplierProduct, Tracking } from './types.ts';

export const adminplusWebConfigured = () => Boolean(process.env.ADMINPLUS_SITE?.trim() && process.env.ADMINPLUS_ID?.trim() && process.env.ADMINPLUS_PW?.trim());

/** "table063" · "table063.adminplus.co.kr" · 전체 주소 → https://table063.adminplus.co.kr */
export function siteOrigin(raw = process.env.ADMINPLUS_SITE ?? '') {
  const host = raw.trim().replace(/^https?:\/\//, '').split('/')[0];
  return `https://${host.includes('.') ? host : `${host}.adminplus.co.kr`}`;
}

let session: { cookie: string; until: number; who: string } | null = null;

const cookieOf = (res: Response) =>
  (res.headers.getSetCookie?.() ?? [])
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');

async function login() {
  const who = `${siteOrigin()}|${process.env.ADMINPLUS_ID}`;
  if (session && session.who === who && session.until > Date.now()) return session.cookie;
  const origin = siteOrigin();
  // 세션 쿠키를 먼저 받고 로그인한다 (PHP 세션)
  const first = await fetch(`${origin}/partner-app/`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  const pre = cookieOf(first);
  const res = await fetch(`${origin}/partner-app/login.chk.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', ...(pre ? { Cookie: pre } : {}) },
    body: new URLSearchParams({ admid: process.env.ADMINPLUS_ID!.trim(), admpwd: process.env.ADMINPLUS_PW!.trim() }),
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  const text = (await res.text()).trim();
  const cookie = [pre, cookieOf(res)].filter(Boolean).join('; ');
  if (!res.ok || /fail|error|틀|없|일치/i.test(text)) throw new Error(`어드민플러스 로그인 실패: ${text.slice(0, 80) || res.status} (사이트·아이디·비밀번호 확인)`);
  session = { cookie, until: Date.now() + 20 * 60_000, who };
  return cookie;
}

async function get(pathAndQuery: string) {
  const res = await fetch(`${siteOrigin()}${pathAndQuery}`, { headers: { Cookie: await login() }, signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  const text = await res.text();
  if (text.trim() === 'logoff') {
    session = null;
    throw new Error('어드민플러스 로그인이 풀렸어요. 다시 시도해 주세요.');
  }
  return text;
}

const notYet = (what: string) => new Error(`아이디·비밀번호 방식의 ${what}은 아직 준비 중이에요. 거래처 사이트에서 OPEN API 키를 받아 넣으면 바로 쓸 수 있어요.`);

export const adminplusWeb: Supplier = {
  kind: 'web',

  async searchProducts(q: string): Promise<SupplierProduct[]> {
    // 화면의 '상품 찾기'와 같은 요청: 한 줄에 <!--상품명{:}옵션번호{:}옵션명{:}{:}{:}상품코드-->
    const text = await get(`/admin/include/lib/prt.search.excel.partner.php?q=${encodeURIComponent(q)}`);
    return text
      .split('\n')
      .map((line): SupplierProduct | null => {
        const m = line.match(/<!--(.*?)-->/);
        if (!m) return null;
        const f = m[1].split('{:}');
        return { code: f[5] ?? '', optionCode: f[1] ?? '', name: f[0] ?? '', option: f[2] ?? '', price: 0, image: line.match(/src=['"]([^'"]+)['"]/)?.[1], soldout: /\[품절\]/.test(line) };
      })
      .filter((p): p is SupplierProduct => p !== null && Boolean(p.code));
  },

  async placeOrders(_orders: PlaceOrder[]): Promise<PlaceResult[]> {
    throw notYet('자동 발주');
  },
  async pendingAmount(_keys: string[]) {
    throw notYet('결제 금액 확인');
  },
  async payWithDeposit(_keys: string[], _total: number): Promise<string> {
    throw notYet('예치금 결제');
  },
  async trackings(_codes: string[]): Promise<Tracking[]> {
    throw notYet('운송장 조회');
  },
  async balance() {
    return null;
  },
};
