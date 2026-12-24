/**
 * 쿠팡 상품 등록 (developers.coupang.com → 상품 API → 상품 생성).
 * 카테고리 추천 → 카테고리 메타(고시정보·필수 구매옵션) → 출고지·반품지 → 상품 임시저장.
 * 사진은 모두 여기서 넣고, 판매자가 쿠팡 윙에서 내용을 확인한 뒤 승인 요청한다.
 * 이미지는 쿠팡이 내려받을 수 있는 공개 주소(vendorPath)여야 한다.
 */
import { env } from '@/server/member/context';
import type { RegisterInput } from '../../lib/market.ts';
import { authorization, parseIds, wingConfigured } from '../../lib/server/coupangWing.ts';

const HOST = 'https://api-gateway.coupang.com';

export const coupangProductConfigured = () => wingConfigured() && Boolean(env('COUPANG_WING_USER_ID')?.trim());

export async function wing<T>(method: 'GET' | 'POST', path: string, query = '', body?: unknown): Promise<T> {
  const res = await fetch(`${HOST}${path}${query ? `?${query}` : ''}`, {
    method,
    headers: {
      Authorization: authorization(method, path, query, env('COUPANG_ACCESS_KEY')!.trim(), env('COUPANG_SECRET_KEY')!.trim()),
      'Content-Type': 'application/json;charset=UTF-8',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
    cache: 'no-store',
  });
  const json = parseIds(await res.text()) as { code?: string | number; message?: string; details?: string } & T;
  if (!res.ok || json.code === 'ERROR') {
    if (res.status === 403) throw new Error('쿠팡이 이 PC(서버)의 접속을 막았어요. 윙 API 키에 등록한 IP가 지금 IP와 같은지 확인해 주세요.');
    throw new Error(`쿠팡: ${[json.message, json.details].filter(Boolean).join(' — ') || res.status}`);
  }
  return json;
}

const vendorId = () => env('COUPANG_VENDOR_ID')!.trim();

export async function coupangPredictCategory(productName: string) {
  const r = await wing<{ data?: { autoCategorizationPredictionResultType?: string; predictedCategoryId?: string; predictedCategoryName?: string } }>(
    'POST',
    '/v2/providers/openapi/apis/api/v1/categorization/predict',
    '',
    { productName },
  );
  const d = r.data;
  return d?.predictedCategoryId ? { id: String(d.predictedCategoryId), name: d.predictedCategoryName ?? '' } : null;
}

type Meta = {
  attributes?: { attributeTypeName: string; required: string; exposed: string; inputType?: string; inputValues?: string[]; basicUnit?: string; groupNumber?: string }[];
  noticeCategories?: { noticeCategoryName: string; noticeCategoryDetailNames: { noticeCategoryDetailName: string; required: string }[] }[];
  certifications?: { certificationType: string; required: string }[];
};

async function categoryMeta(code: string) {
  return (await wing<{ data?: Meta }>('GET', `/v2/providers/seller_api/apis/api/v1/marketplace/meta/category-related-metas/display-category-codes/${encodeURIComponent(code)}`)).data ?? {};
}

async function shippingPlace() {
  const r = await wing<{ content?: { outboundShippingPlaceCode: number | string; usable?: boolean }[] }>('GET', '/v2/providers/marketplace_openapi/apis/api/v2/vendor/shipping-place/outbound', 'pageNum=1&pageSize=50');
  const p = r.content?.find((x) => x.usable !== false);
  if (!p) throw new Error('쿠팡 윙에 출고지가 없어요. 윙 → 판매자정보 → 주소록에서 출고지를 먼저 만들어 주세요.');
  return String(p.outboundShippingPlaceCode);
}

type ReturnCenter = {
  returnCenterCode: string;
  shippingPlaceName: string;
  deliverCode?: string;
  usable?: boolean;
  placeAddresses?: { companyContactNumber?: string; returnZipCode?: string; returnAddress?: string; returnAddressDetail?: string }[];
};
/** 설정의 연결 확인: 상품 등록에 꼭 필요한 출고지·반품지를 읽어 본다 */
export async function coupangCheck() {
  await Promise.all([shippingPlace(), returnCenter()]);
  return '연결 정상 · 출고지·반품지 있음';
}

async function returnCenter() {
  const r = await wing<{ data?: { content?: ReturnCenter[] } }>('GET', `/v2/providers/openapi/apis/api/v5/vendors/${encodeURIComponent(vendorId())}/returnShippingCenters`, 'pageNum=1&pageSize=50');
  const c = r.data?.content?.find((x) => x.usable !== false);
  if (!c) throw new Error('쿠팡 윙에 반품지가 없어요. 윙 → 판매자정보 → 주소록에서 반품지를 먼저 만들어 주세요.');
  return c;
}

/** 농산물·식품 고시정보를 고르고 항목은 모두 채운다 (모르는 건 '상세페이지 참조') */
export function noticesFor(meta: Meta, input: RegisterInput) {
  const cats = meta.noticeCategories ?? [];
  const cat = cats.find((c) => /농|수산|축산/.test(c.noticeCategoryName)) ?? cats.find((c) => /식품/.test(c.noticeCategoryName)) ?? cats[0];
  if (!cat) return [];
  return cat.noticeCategoryDetailNames.map((d) => {
    const n = d.noticeCategoryDetailName;
    const content = /원산지|생산지/.test(n) ? input.origin : /^품목|제품명|상품명/.test(n) ? input.name : /중량|용량|수량|크기/.test(n) ? [input.weight, input.count > 1 ? `${input.count}개` : ''].filter(Boolean).join(' / ') || '상세페이지 참조' : /전화|상담/.test(n) ? input.phone : '상세페이지 참조';
    return { noticeCategoryName: cat.noticeCategoryName, noticeCategoryDetailName: n, content: content.trim() || '상세페이지 참조' }; // 빈칸이면 쿠팡이 등록을 거절한다
  });
}

/** 필수 구매옵션 중 중량·수량은 입력값으로 채운다. 나머지 필수는 쿠팡이 알려 주는 메시지로 안내 */
export function attributesFor(meta: Meta, input: RegisterInput) {
  const out: { attributeTypeName: string; attributeValueName: string; exposed?: string }[] = [];
  const usedGroups = new Set<string>();
  for (const a of meta.attributes ?? []) {
    if (a.required !== 'MANDATORY' || a.exposed !== 'EXPOSED') continue;
    if (a.groupNumber && a.groupNumber !== 'NONE' && usedGroups.has(a.groupNumber)) continue;
    let v = '';
    if (/중량/.test(a.attributeTypeName) && input.weight) v = input.weight.replace(/\s/g, '');
    else if (/수량/.test(a.attributeTypeName)) v = `${Math.max(1, input.count)}${a.basicUnit || '개'}`;
    if (!v) continue;
    if (a.groupNumber && a.groupNumber !== 'NONE') usedGroups.add(a.groupNumber);
    out.push({ attributeTypeName: a.attributeTypeName, attributeValueName: v });
  }
  if (!out.length) out.push({ attributeTypeName: '수량', attributeValueName: `${Math.max(1, input.count)}개` });
  return out;
}

const kstDate = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

export async function coupangCreateProduct(input: RegisterInput, images: { main: string; extra: string[]; detail: string[] }) {
  const [meta, outbound, ret] = await Promise.all([categoryMeta(input.coupangCategory), shippingPlace(), returnCenter()]);
  const addr = ret.placeAddresses?.[0] ?? {};
  const free = input.deliveryFee <= 0;
  const body = {
    displayCategoryCode: Number(input.coupangCategory),
    sellerProductName: input.name,
    vendorId: vendorId(),
    saleStartedAt: `${kstDate()}T00:00:00`,
    saleEndedAt: '2099-01-01T23:59:59',
    displayProductName: input.name,
    brand: 'GENERIC',
    generalProductName: input.name,
    deliveryMethod: input.coldFresh ? 'COLD_FRESH' : 'SEQUENCIAL',
    deliveryCompanyCode: ret.deliverCode || 'CJGLS',
    deliveryChargeType: free ? 'FREE' : 'NOT_FREE',
    deliveryCharge: free ? 0 : input.deliveryFee,
    freeShipOverAmount: 0,
    deliveryChargeOnReturn: input.returnFee,
    remoteAreaDeliverable: 'N',
    unionDeliveryType: 'NOT_UNION_DELIVERY',
    returnCenterCode: ret.returnCenterCode,
    returnChargeName: ret.shippingPlaceName,
    companyContactNumber: addr.companyContactNumber ?? input.phone,
    returnZipCode: addr.returnZipCode ?? '',
    returnAddress: addr.returnAddress ?? '',
    returnAddressDetail: addr.returnAddressDetail ?? '',
    returnCharge: input.returnFee,
    outboundShippingPlaceCode: outbound,
    vendorUserId: env('COUPANG_WING_USER_ID')!.trim(),
    requested: false, // 임시저장 — 판매자가 내용을 확인한 뒤 윙에서 승인 요청한다
    items: [
      {
        itemName: input.optionName || input.name,
        originalPrice: Math.max(input.originalPrice, input.salePrice),
        salePrice: input.salePrice,
        maximumBuyCount: input.stock,
        maximumBuyForPerson: 0,
        maximumBuyForPersonPeriod: 1,
        outboundShippingTimeDay: input.shipDays,
        unitCount: Math.max(1, input.count),
        adultOnly: 'EVERYONE',
        taxType: input.taxFree ? 'FREE' : 'TAX',
        parallelImported: 'NOT_PARALLEL_IMPORTED',
        overseasPurchased: 'NOT_OVERSEAS_PURCHASED',
        pccNeeded: false,
        barcode: '',
        emptyBarcode: true,
        emptyBarcodeReason: '농산물로 바코드 없음',
        certifications: [{ certificationType: 'NOT_REQUIRED', certificationCode: '' }],
        searchTags: input.tags,
        images: [images.main, ...images.extra.slice(0, 9)].map((vendorPath, i) => ({ imageOrder: i, imageType: i === 0 ? 'REPRESENTATION' : 'DETAIL', vendorPath })),
        notices: noticesFor(meta, input),
        attributes: attributesFor(meta, input),
        contents: [
          {
            contentsType: 'TEXT',
            contentDetails: [{ content: `<html><div>${images.detail.map((u) => `<img src="${u}" style="width:100%" />`).join('')}</div></html>`, detailType: 'TEXT' }],
          },
        ],
        offerCondition: 'NEW',
      },
    ],
    manufacture: 'GENERIC',
  };
  type Res = { code?: string; message?: string; data?: string | number | Res; details?: string };
  const r = await wing<Res>('POST', '/v2/providers/seller_api/apis/api/v1/marketplace/seller-products', '', body);
  // 문서 예시처럼 { code:"200", data:{ code:"SUCCESS", data: 상품ID } }로 한 겹 더 싸여 올 수 있다
  const inner = typeof r.data === 'object' && r.data ? r.data : r;
  if (inner.code === 'ERROR') throw new Error(`쿠팡: ${[inner.message, inner.details].filter(Boolean).join(' — ')}`);
  const id = typeof inner.data === 'object' ? '' : String(inner.data ?? '');
  if (!id) throw new Error(`쿠팡이 상품번호를 돌려주지 않았어요: ${inner.message ?? ''}`);
  return { id, warning: inner.details ?? '' };
}

type SavedItem = { images?: { cdnPath?: string }[]; contents?: unknown };
/** 저장된 상품이 우리가 올린 주소를 더는 쓰지 않는지 (쿠팡이 사진을 모두 자기 서버로 복사했는지) */
export const copiedByCoupang = (items: SavedItem[] | undefined, urls: string[]) => {
  if (!items?.length) return false;
  const contents = JSON.stringify(items.map((i) => i.contents ?? null));
  return items.every((i) => i.images?.length && i.images.every((x) => x.cdnPath)) && !urls.some((u) => contents.includes(u));
};

/** 쿠팡이 사진을 복사할 때까지 잠깐 기다린다. 확인되지 않으면 false — 그때는 원본을 지우면 안 된다 */
export async function waitUntilCopied(id: string, urls: string[], tries = 8, gapMs = 2500) {
  for (let n = 0; n < tries; n++) {
    const r = await wing<{ data?: { items?: SavedItem[] } }>('GET', `/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/${encodeURIComponent(id)}`).catch(() => null);
    if (copiedByCoupang(r?.data?.items, urls)) return true;
    if (n < tries - 1) await new Promise((ok) => setTimeout(ok, gapMs));
  }
  return false;
}

/** 저장하자마자 쿠팡이 반려했으면 그 이유 (사진 크기 등은 저장 뒤에 검사해서, 저장 응답만으로는 알 수 없다) */
export async function coupangRejection(id: string) {
  const r = await wing<{ data?: { statusName?: string; status?: string; comment?: string }[] }>('GET', `/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/${encodeURIComponent(id)}/histories`).catch(() => null);
  const last = r?.data?.[0];
  return (last?.statusName ?? last?.status) === '승인반려' ? last?.comment || '이유를 알 수 없어요' : null;
}
