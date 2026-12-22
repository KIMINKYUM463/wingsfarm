import { STORES, withStore } from "@/lib/idb";

/** 상세페이지 편집기 → 마켓 상품 등록 화면으로 넘기는 이미지 (이 브라우저 안에서만, 한 번 꺼내면 지움) */
export type MarketHandoff = { projectId?: string; name: string; main: Blob; detail: Blob[] };
const KEY = "market";

export const putMarketHandoff = (h: MarketHandoff) =>
  withStore(STORES.handoff, "readwrite", (s) => s.put({ ...h, id: KEY, createdAt: Date.now() }));

export async function takeMarketHandoff(): Promise<MarketHandoff | null> {
  const req = await withStore(STORES.handoff, "readonly", (s) => s.get(KEY) as IDBRequest<MarketHandoff | undefined>);
  if (!req.result) return null;
  await withStore(STORES.handoff, "readwrite", (s) => s.delete(KEY));
  return req.result;
}
