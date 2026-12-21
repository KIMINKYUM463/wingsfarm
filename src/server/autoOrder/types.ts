/** 거래처(어드민플러스) 연결 방식 — OPEN API 키 또는 아이디·비밀번호(웹) — 의 공통 모양 */

export type SupplierProduct = { code: string; optionCode: string; name: string; option: string; price: number; image?: string; soldout: boolean };

export type PlaceOrder = {
  /** 우리 쪽 주문번호 = 쿠팡 묶음배송번호. 거래처에서 중복 발주를 막는 열쇠 */
  code: string;
  receiver: { name: string; phone: string; zip: string; addr1: string; addr2: string };
  message: string;
  items: { code: string; optionCode: string; qty: number }[];
};

export type PlaceResult =
  | { code: string; ok: true; orderKey: string; supplierOrderCode: string }
  | { code: string; ok: false; unknown?: boolean; message: string };

export type Tracking = { code: string; status: string; courier: string; invoice: string };

export interface Supplier {
  kind: 'api' | 'web';
  searchProducts(q: string): Promise<SupplierProduct[]>;
  placeOrders(orders: PlaceOrder[]): Promise<PlaceResult[]>;
  /** 결제 대기 주문 금액 (없으면 null) */
  pendingAmount(orderKeys: string[]): Promise<(number | null)[]>;
  /** total이 거래처가 계산한 금액과 다르면 결제하지 않고 오류 */
  payWithDeposit(orderKeys: string[], total: number): Promise<string>;
  trackings(codes: string[]): Promise<Tracking[]>;
  balance(): Promise<number | null>;
}
