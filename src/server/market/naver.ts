/**
 * 스마트스토어 — 네이버 커머스API (apicenter.commerce.naver.com에서 애플리케이션 등록 → ID·시크릿).
 * 토큰: client_secret_sign = base64(bcrypt(client_id + "_" + timestamp, client_secret)), type=SELF.
 * 상품 이미지는 네이버에 먼저 올린 주소만 쓸 수 있다.
 *
 * ponytail: 공식 문서 사이트가 자동 접속을 막아 필드는 알려진 v2 상품 등록 형식으로 만들었다.
 * 네이버가 거절하면 그 메시지를 그대로 화면에 보여 준다 — 처음 등록 때 메시지를 보고 맞춘다.
 */
import { env, memberKey } from '@/server/member/context';
import bcrypt from 'bcryptjs';
import type { RegisterInput } from '../../lib/market.ts';

const BASE = 'https://api.commerce.naver.com/external';

export const naverConfigured = () => Boolean(env('NAVER_COMMERCE_CLIENT_ID')?.trim() && env('NAVER_COMMERCE_CLIENT_SECRET')?.trim());

/** 회원·애플리케이션마다 따로 */
const tokens = new Map<string, { value: string; until: number }>();

async function accessToken() {
  const id = env('NAVER_COMMERCE_CLIENT_ID')!.trim();
  const key = memberKey(id);
  const token = tokens.get(key);
  if (token && token.until > Date.now()) return token.value;
  const secret = env('NAVER_COMMERCE_CLIENT_SECRET')!.trim();
  const timestamp = String(Date.now());
  const sign = Buffer.from(bcrypt.hashSync(`${id}_${timestamp}`, secret)).toString('base64');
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

export async function naverCreateProduct(input: RegisterInput, images: { main: string; extra: string[]; detail: string[] }) {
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
        originAreaInfo: { originAreaCode: '00', content: input.origin },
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
            productName: input.name,
            size: [input.weight, input.count > 1 ? `${input.count}개` : ''].filter(Boolean).join(' / ') || '상세페이지 참조',
            producer: '상세페이지 참조',
            location: input.origin,
            packDateText: '상세페이지 참조',
            expirationDateText: '상세페이지 참조',
            consumptionDateText: '수령 후 빠른 섭취 권장',
            productComposition: '상세페이지 참조',
            storageMethod: '상세페이지 참조',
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
