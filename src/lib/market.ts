import { isAgriProduct } from "./agri.ts";

/**
 * 마켓 상품 등록(쿠팡·스마트스토어) — 화면과 서버가 함께 쓰는 입력 모양과 가격 계산.
 */

export interface RegisterInput {
  name: string;
  /** 옵션 이름, 예: "5kg 가정용" */
  optionName: string;
  /** 중량 등 구매옵션 값, 예: "5kg" */
  weight: string;
  /** 한 상품에 든 개수 */
  count: number;
  salePrice: number;
  /** 할인 전 가격(정가). 판매가보다 크면 할인율로 보인다 */
  originalPrice: number;
  stock: number;
  origin: string;
  taxFree: boolean;
  /** 배송비 0이면 무료배송 */
  deliveryFee: number;
  returnFee: number;
  /** 주문 후 출고까지 일수 */
  shipDays: number;
  tags: string[];
  /** 고객센터·AS 전화 */
  phone: string;
  coupangCategory: string;
  naverCategory: string;
  /** 쿠팡 신선냉동 배송 */
  coldFresh: boolean;
}

export type MarketResult = { market: "coupang" | "naver"; ok: boolean; id?: string; message: string };

/**
 * 원가·마진·수수료 → 판매가 (100원 단위 올림).
 * 판매가 × (1 − 수수료 − 마진) ≥ 원가 + 배송비
 */
export function priceFor(cost: number, marginPct: number, feePct: number, shipping = 0) {
  const keep = 1 - (marginPct + feePct) / 100;
  if (keep <= 0.05) return 0;
  return Math.ceil((cost + shipping) / keep / 100) * 100;
}

/** 정가: 판매가에서 discountPct% 할인된 것처럼 보이게 (100원 단위) */
export const listPriceFor = (sale: number, discountPct = 30) => (discountPct > 0 && discountPct < 90 ? Math.ceil(sale / (1 - discountPct / 100) / 100) * 100 : sale);

/** 검색어: 쉼표·줄바꿈으로 나누고 쿠팡 규칙(20자, 20개, 일부 특수문자만)에 맞춘다 */
export function cleanTags(raw: string) {
  return [...new Set(raw.split(/[,\n#]/).map((t) => t.replace(/[^\p{L}\p{N}\s!@#$%^&*\-+;:'.]/gu, "").trim().slice(0, 20)).filter(Boolean))].slice(0, 20);
}

/** 쿠팡 시장가 비교용 공용 계산 (서버 라우트·화면 공용) */

/** 상품명에서 총중량(kg): "2kg", "500g", "1.5키로". 묶음("x 2", "2팩")은 곱한다 */
export function weightKg(title: string): number | null {
  const kg = title.match(/(\d+(?:\.\d+)?)\s*(?:kg|키로)/i);
  const g = kg ? null : title.match(/(\d{2,4})\s*g(?![a-z])/i);
  const base = kg ? Number(kg[1]) : g ? Number(g[1]) / 1000 : 0;
  if (!base) return null;
  const pack = title.match(/[x×]\s*(\d{1,2})(?!\d)|(\d{1,2})\s*(?:팩|봉|개입|박스)/i);
  return Math.round(base * (pack ? Number(pack[1] ?? pack[2]) || 1 : 1) * 100) / 100;
}

/** B2B 옵션명 → 쿠팡 검색어: 꾸밈말([단독]·★·초특가·괄호)을 빼고 앞 5낱말 */
export function marketQuery(name: string) {
  return name
    .replace(/\[[^\]]*\]|\([^)]*\)|[★☆⭐❌]/g, " ")
    .replace(/초특가|단독|특가|최저가|무료배송|산지직송|신제품|기획세트|\//g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 5)
    .join(" ");
}

/** 중량이 ±35% 안인 상품만 (같은 규격끼리 비교) */
export const similarWeight = (a: number | null, b: number | null) => !!a && !!b && Math.abs(a / b - 1) <= 0.35;

/** 등급·산지처럼 품목이 아닌 검색어 낱말 */
const NOT_ITEM = /^(특|상|중|대|소|[A-Za-z]+급|특급|국산|국내산|수입|러시아|미국|칠레|노르웨이|중국|제주|산지|생물|냉동|냉장|자숙|손질|가정용|선물용|프리미엄)$/;

/**
 * 쿠팡 파트너스 검색은 맞는 상품이 없으면 엉뚱한 인기 상품(섬유유연제·프라이팬)을 돌려준다.
 * 농수산물이면서 검색어의 품목 낱말(2글자 이상)이 상품명에 들어 있는 것만 남긴다.
 */
export function relevant(title: string, query: string) {
  if (!isAgriProduct(title)) return false;
  const words = query.replace(/[^가-힣A-Za-z0-9\s]/g, " ").split(/\s+/).filter((w) => /[가-힣]{2,}/.test(w) && !NOT_ITEM.test(w));
  return words.length === 0 || words.some((w) => title.includes(w));
}
