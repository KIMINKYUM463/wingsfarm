import type { Product } from './types'

// 원산지는 추측하지 않는다. 상품 데이터에 없으면 null → 판매자가 직접 입력해야 등록된다.
export function parseOrigin(value: string | undefined): string | null {
  const v = value?.trim()
  return v && !v.includes('상세페이지') ? v : null
}

export function originOf(product: Pick<Product, 'origin' | 'description'>): string | null {
  return parseOrigin(product.origin) ?? parseOrigin(product.description.match(/원산지\s*:\s*([^\n]*)/)?.[1])
}

/** 쿠팡 검색어. "국내산"은 원산지가 국내산일 때만 넣는다. */
export function searchKeywords(item: string, origin: string | null): string[] {
  const words = [item, `제철${item}`, `${item}선물`, `산지직송${item}`, '농장직송']
  return origin && /^국내산( |$)/.test(origin) && !origin.includes('/') ? [...words, '국내산'] : words
}
