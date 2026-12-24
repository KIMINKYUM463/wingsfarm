/**
 * 스마트스토어 — 네이버 커머스API (apicenter.commerce.naver.com에서 애플리케이션 등록 → ID·시크릿).
 * 토큰: client_secret_sign = base64(bcrypt(client_id + "_" + timestamp, client_secret)), type=SELF.
 * 상품 이미지는 네이버에 먼저 올린 주소만 쓸 수 있다.
 *
 * 형식: 네이버 커머스API 공식 GitHub(commerce-api-naver)의 상품 등록 요청 예시(#1758)와 단위가격 공지(#785).
 * 네이버가 거절하면 그 메시지를 그대로 화면에 보여 준다.
 */
import { env, memberKey } from '@/server/member/context';
import bcrypt from 'bcryptjs';
import type { RegisterInput } from '../../lib/market.ts';

const BASE = 'https://api.commerce.naver.com/external';

export const naverConfigured = () => Boolean(env('NAVER_COMMERCE_CLIENT_ID')?.trim() && env('NAVER_COMMERCE_CLIENT_SECRET')?.trim());

/** 회원·애플리케이션마다 따로 */
const tokens = new Map<string, { value: string; until: number }>();

export async function accessToken(fresh = false) {
  const id = env('NAVER_COMMERCE_CLIENT_ID')!.trim();
  const secret = env('NAVER_COMMERCE_CLIENT_SECRET')!.trim();
  const key = memberKey(`${id}|${secret}`); // 시크릿을 바꾸면 예전 토큰을 쓰지 않는다
  const token = tokens.get(key);
  if (!fresh && token && token.until > Date.now()) return token.value;
  const timestamp = String(Date.now());
  let sign: string;
  try {
    sign = Buffer.from(bcrypt.hashSync(`${id}_${timestamp}`, secret)).toString('base64');
  } catch {
    throw new Error('애플리케이션 시크릿이 올바르지 않아요. $2a$로 시작하는 값 전체를 다시 복사해 넣어 주세요');
  }
  const res = await fetch(`${BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, timestamp, client_secret_sign: sign, grant_type: 'client_credentials', type: 'SELF' }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; message?: string };
  if (!res.ok || !json.access_token) throw new Error(`스마트스토어 로그인 실패: ${json.message ?? res.status} (애플리케이션 ID·시크릿, API 호출 IP 확인)`);
  tokens.set(key, { value: json.access_token, until: Date.now() + Math.max(60, (json.expires_in ?? 3600) - 300) * 1000 });
  return json.access_token;
}

type NaverError = { message?: string; invalidInputs?: { name?: string; message?: string }[] };
const errorText = (j: NaverError, status: number) =>
  [j.message ?? `오류 ${status}`, ...(j.invalidInputs ?? []).map((i) => `${i.name}: ${i.message}`)].join(' · ');

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as T & NaverError;
  if (!res.ok) throw new Error(`스마트스토어: ${errorText(json, res.status)}`);
  return json;
}

/** 이미지를 네이버에 올리고 주소를 돌려준다 (한 번에 10장까지) */
export async function naverUploadImages(files: { name: string; data: Buffer; type: string }[]) {
  const urls: string[] = [];
  for (let i = 0; i < files.length; i += 10) {
    const form = new FormData();
    for (const f of files.slice(i, i + 10)) form.append('imageFiles', new Blob([new Uint8Array(f.data)], { type: f.type }), f.name);
    const res = await fetch(`${BASE}/v1/product-images/upload`, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}` }, body: form, signal: AbortSignal.timeout(60_000) });
    const json = (await res.json().catch(() => ({}))) as { images?: { url: string }[] } & NaverError;
    if (!res.ok || !json.images) throw new Error(`스마트스토어 이미지 올리기 실패: ${errorText(json, res.status)}`);
    urls.push(...json.images.map((x) => x.url));
  }
  return urls;
}

type Category = { id: string; wholeCategoryName: string; last: boolean };
let categories: { at: number; list: Category[] } | null = null;

/** 카테고리 이름으로 찾기 (마지막 단계만). 전체 목록은 하루 동안 기억한다 */
export async function naverSearchCategory(q: string) {
  if (!categories || Date.now() - categories.at > 86400_000) categories = { at: Date.now(), list: await call<Category[]>('GET', '/v1/categories?last=true') };
  const words = q.trim().split(/\s+/).filter(Boolean);
  return categories.list.filter((c) => c.last && words.every((w) => c.wholeCategoryName.includes(w))).slice(0, 30).map((c) => ({ id: String(c.id), name: c.wholeCategoryName }));
}

/**
 * 단위가격(2026-04-29부터 대상 카테고리 필수): "5kg" × 2 → 10,000g, 100g당 가격으로 표시.
 * 중량을 읽지 못하면 null
 */
export function unitCapacityOf(weight: string, count: number) {
  const m = weight.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(kg|g|l|ml|개|구|포|매)(?![a-z])/i);
  if (!m || !(Number(m[1]) > 0)) return null;
  const unit = m[2].toLowerCase();
  const big = unit === 'kg' || unit === 'l';
  const total = Math.round(Number(m[1]) * (big ? 1000 : 1) * Math.max(1, count) * 1000) / 1000;
  const small = { kg: 'g', l: 'ml' }[unit] ?? unit;
  return { unitPriceYn: true, totalCapacityValue: total, unitCapacity: small === 'g' || small === 'ml' ? 100 : 1, indicationUnit: small };
}

async function unitPrice(input: RegisterInput) {
  const c = await call<{ exceptionalCategories?: string[] }>('GET', `/v1/categories/${encodeURIComponent(input.naverCategory)}`);
  if (!c.exceptionalCategories?.includes('UNIT_PRICE')) return {};
  const unitCapacity = unitCapacityOf(input.weight, input.count);
  if (!unitCapacity) throw new Error('스마트스토어: 이 카테고리는 단위가격 표시가 필수예요. 중량을 ‘5kg’, ‘500g’처럼 숫자와 단위로 넣어 주세요.');
  return { unitCapacity };
}

/** 원산지: 입력한 글을 그대로 넣는 '직접 입력' 코드를 네이버 목록에서 찾고, 없으면 '상세설명에 표시' */
async function originArea(origin: string) {
  const r = await call<unknown>('GET', '/v1/product-origin-areas').catch(() => null);
  const list = (Array.isArray(r) ? r : Object.values(r ?? {}).find(Array.isArray) ?? []) as { code?: string; name?: string }[];
  const direct = list.find((o) => /직접\s*입력/.test(o.name ?? ''))?.code;
  return direct ? { originAreaCode: direct, content: origin } : { originAreaCode: '03', content: '상세설명에 표시' };
}

export async function naverCreateProduct(input: RegisterInput, images: { main: string; extra: string[]; detail: string[] }) {
  const [unit, origin] = await Promise.all([unitPrice(input), originArea(input.origin)]);
  const detailContent = images.detail.map((u) => `<img src="${u}" style="width:100%;display:block" />`).join('');
  const discount = input.originalPrice > input.salePrice ? input.originalPrice - input.salePrice : 0;
  const body = {
    originProduct: {
      statusType: 'SALE',
      saleType: 'NEW',
      leafCategoryId: input.naverCategory,
      name: input.name,
      detailContent,
      images: { representativeImage: { url: images.main }, optionalImages: images.extra.slice(0, 9).map((url) => ({ url })) },
      // 네이버는 판매가가 정가이고 할인은 즉시할인으로 건다
      salePrice: discount ? input.originalPrice : input.salePrice,
      stockQuantity: input.stock,
      deliveryInfo: {
        deliveryType: 'DELIVERY',
        deliveryAttributeType: 'NORMAL',
        deliveryCompany: 'CJGLS',
        deliveryFee: input.deliveryFee > 0 ? { deliveryFeeType: 'PAID', baseFee: input.deliveryFee, deliveryFeePayType: 'PREPAID' } : { deliveryFeeType: 'FREE' },
        claimDeliveryInfo: { returnDeliveryFee: input.returnFee, exchangeDeliveryFee: input.returnFee * 2 },
      },
      detailAttribute: {
        afterServiceInfo: { afterServiceTelephoneNumber: input.phone, afterServiceGuideContent: '상품 이상 시 고객센터로 연락 주세요.' },
        originAreaInfo: origin,
        ...unit,
        minorPurchasable: true,
        taxType: input.taxFree ? 'DUTYFREE' : 'TAX',
        seoInfo: { sellerTags: input.tags.slice(0, 10).map((text) => ({ text })) },
        productInfoProvidedNotice: {
          productInfoProvidedNoticeType: 'FOOD',
          food: {
            returnCostReason: '상세페이지 참조',
            noRefundReason: '신선식품 특성상 단순 변심 반품 불가',
            qualityAssuranceStandard: '상세페이지 참조',
            compensationProcedure: '상세페이지 참조',
            troubleShootingContents: '상세페이지 참조',
            foodItem: input.name,
            weight: input.weight || '상세페이지 참조',
            amount: `${input.count}개`,
            size: [input.weight, input.count > 1 ? `${input.count}개` : ''].filter(Boolean).join(' / ') || '상세페이지 참조',
            producer: '상세페이지 참조',
            packDateText: '상세페이지 참조',
            consumptionDateText: '수령 후 빠른 섭취 권장',
            productComposition: '상세페이지 참조',
            relevantLawContent: '상세페이지 참조',
            keep: '상세페이지 참조',
            adCaution: '상세페이지 참조',
            customerServicePhoneNumber: input.phone,
          },
        },
      },
      ...(discount ? { customerBenefit: { immediateDiscountPolicy: { discountMethod: { value: discount, unitType: 'WON' } } } } : {}),
    },
    smartstoreChannelProduct: { naverShoppingRegistration: true, channelProductDisplayStatusType: 'ON' },
  };
  const json = await call<{ originProductNo?: number; smartstoreChannelProductNo?: number }>('POST', '/v2/products', body);
  return String(json.smartstoreChannelProductNo ?? json.originProductNo ?? '');
}
