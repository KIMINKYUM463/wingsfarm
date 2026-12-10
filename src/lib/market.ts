import { isAgriProduct } from "./agri.ts";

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
