/**
 * 턴업팜 B2B 발주 — 수강생이 쿠팡 주문을 턴업에 발주하고(입금), 운영자가 모아 어드민플러스에 넣고 송장을 나눠 준다.
 * 화면과 서버가 함께 쓰는 모양과 계산 (저장·호출은 server/b2b). 받는 분 정보는 담지 않는다.
 */
import { products } from "./products.ts";

/** wait 입금 대기 → paid 입금 확인 → sent 어드민플러스 발주 → done 쿠팡 송장 입력 · cancel 취소 */
export type B2bStatus = "wait" | "paid" | "sent" | "done" | "cancel";
export const B2B_STATUS_TEXT: Record<B2bStatus, string> = {
  wait: "입금 대기",
  paid: "입금 확인 · 발주 준비",
  sent: "발주 완료 · 송장 대기",
  done: "송장 입력 완료",
  cancel: "취소",
};

export interface B2bOption {
  key: string;
  product: string;
  name: string;
  price: number;
  /** 무료배송 상품 */
  free: boolean;
}

export interface B2bItem {
  vendorItemId: string;
  /** 쿠팡 상품명 */
  coupang: string;
  qty: number;
  option: string;
  product: string;
  optionName: string;
  price: number;
  free: boolean;
}

export interface B2bOrder {
  id: string;
  /** 회원 id (혼자 쓰기면 "") */
  member: string;
  /** 입금자명 — 운영자가 입금을 맞춰 본다 */
  payer: string;
  /** 쿠팡 묶음배송번호 = 어드민플러스 거래처 주문번호 */
  box: string;
  orderId: string;
  items: B2bItem[];
  goods: number;
  shipping: number;
  total: number;
  status: B2bStatus;
  courier?: string;
  invoice?: string;
  message?: string;
  at: string;
  updated: string;
}

// ponytail: 옵션 열쇠가 상품 목록 순서(P001-0)라, 목록을 고치면 수강생 연결이 어긋날 수 있다. 자주 바뀌면 상품마다 고정 코드를 둔다
export const B2B_OPTIONS: B2bOption[] = products
  .filter((p) => !p.soldOut)
  .flatMap((p) => p.options.map((o, i) => ({ key: `${p.id}-${i}`, product: p.name, name: o.name, price: o.price, free: p.shipping === "무료" })));

export const findOption = (key: string | undefined) => B2B_OPTIONS.find((o) => o.key === key);

const words = (s: string) => new Set(s.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").match(/[가-힣]{2,}|\d+(?:\.\d+)?(?:kg|g|개|과|미|마리)/gi) ?? []);

/** 쿠팡 상품명과 낱말이 가장 많이 겹치는 턴업 옵션 (옵션 이름의 두 낱말 이상 겹칠 때만, 없으면 "") */
export function suggestOption(name: string): string {
  const mine = words(name);
  let best = { key: "", score: 3 };
  for (const o of B2B_OPTIONS) {
    // 옵션 이름이 맞는 쪽을 더 쳐서, 같은 상품의 다른 중량 옵션과 갈리게
    let score = 0;
    for (const w of words(o.name)) if (mine.has(w)) score += 2;
    for (const w of words(o.product)) if (mine.has(w)) score++;
    if (score > best.score) best = { key: o.key, score };
  }
  return best.key;
}

export const isIsland = (address: string) => /제주|서귀포|울릉|백령|옹진|강화/.test(address);

/** 턴업 배송비 — 모두 무료배송이면 0(제주·도서산간 5,000), 아니면 4,000(제주·도서산간 9,000) */
export function shippingFee(items: { free: boolean }[], island: boolean) {
  if (!items.length) return 0;
  return items.every((i) => i.free) ? (island ? 5000 : 0) : island ? 9000 : 4000;
}

export const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
