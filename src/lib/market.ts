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
  /** 등록 후 자동 발주에 쓸 거래처 상품 (없으면 연결 안 함) */
  supplier?: { code: string; optionCode: string; name: string; option: string; qty: number };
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
