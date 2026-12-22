import { STORES, getAll, withStore } from "@/lib/idb";

/**
 * 마켓 상품 등록 화면의 임시저장 (이 브라우저 안에만, 사진 포함).
 * 상세페이지에서 넘겨받는 자료와 같은 저장소를 쓰고 kind로 구분한다.
 */
export interface MarketDraft<T> {
  id: string;
  kind: "marketDraft";
  createdAt: number;
  /** 마켓에 올린 뒤에도 남겨 두되, 두 번 올리지 않게 표시한다 */
  uploaded: boolean;
  data: T;
}

export async function listMarketDrafts<T>(): Promise<MarketDraft<T>[]> {
  const all = await getAll<MarketDraft<T>>(STORES.handoff);
  return all.filter((x) => x.kind === "marketDraft").sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveMarketDraft<T>(id: string, data: T, uploaded = false) {
  const draft: MarketDraft<T> = { id, kind: "marketDraft", createdAt: Date.now(), uploaded, data };
  await withStore(STORES.handoff, "readwrite", (s) => void s.put(draft));
  return draft;
}

export const removeMarketDraft = (id: string) => withStore(STORES.handoff, "readwrite", (s) => void s.delete(id));
