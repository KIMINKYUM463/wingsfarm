import { uid } from "@/lib/format";
import { STORES, getAll, withStore } from "@/lib/idb";

/**
 * 마켓 상품 등록 화면의 임시저장. 서버에 저장해 다른 PC에서도 이어 쓴다.
 * 서버에 닿지 못하면 이 브라우저에 잠깐 두었다가, 다음에 목록을 부를 때 서버로 옮긴다.
 */
type Photos = { main: File[]; extra: File[]; detail: File[] };
type PhotoPaths = Record<keyof Photos, string[]>;
const GROUPS = ["main", "extra", "detail"] as const;

export interface MarketDraft<T> {
  id: string;
  createdAt: number;
  /** 마켓에 올린 뒤에도 남겨 두되, 두 번 올리지 않게 표시한다 */
  uploaded: boolean;
  /** 서버가 지우는 시각 (안 지우면 null) */
  expiresAt: string | null;
  data: Omit<T, keyof Photos>;
  photos: PhotoPaths;
}
interface LocalDraft<T> {
  id: string;
  kind: "marketDraft";
  createdAt: number;
  uploaded: boolean;
  baseAt?: number;
  data: T;
}

class DraftError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/lever/functions/v1/${path}`, {
    method,
    cache: "no-store",
    ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new DraftError(json.message || json.error || "임시저장 서버가 응답하지 않아요.", res.status);
  return json.data as T;
}

/** 이미 서버에 올린 사진 → 경로 (다시 저장할 때 새 사진만 올린다) */
let known = new WeakMap<File, string>();

async function uploadPhotos(files: File[]) {
  const fresh = [...new Set(files)].filter((x) => !known.has(x));
  for (let i = 0; i < fresh.length; i += 10) {
    const part = fresh.slice(i, i + 10);
    const { uploadUrls } = await api<{ uploadUrls: { fileKey: string; path: string; signedUrl: string }[] }>("projects/upload/product/presigned-urls", "POST", {
      files: part.map((x, n) => ({ fileKey: String(n), fileName: x.name, contentType: x.type })),
    });
    await Promise.all(
      uploadUrls.map(async (u) => {
        const file = part[Number(u.fileKey)];
        const res = await fetch(u.signedUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
        if (!res.ok) throw new DraftError("사진을 올리지 못했어요.", res.status);
        known.set(file, u.path);
      }),
    );
  }
  return files.map((x) => known.get(x)!);
}

async function send<T extends Photos>(id: string, work: T, uploaded: boolean, baseAt: number) {
  const { main, extra, detail, ...data } = work;
  const put = async () => {
    const paths = await uploadPhotos([...main, ...extra, ...detail]);
    const photos: PhotoPaths = { main: paths.slice(0, main.length), extra: paths.slice(main.length, main.length + extra.length), detail: paths.slice(main.length + extra.length) };
    return api<MarketDraft<T>>(`market-drafts/${id}`, "PUT", { data, photos, uploaded, baseAt });
  };
  try {
    return await put();
  } catch (err) {
    // 다른 PC에서 지우거나 기한이 지나 사진이 서버에 없다 → 전부 다시 올린다
    if (!(err instanceof DraftError) || err.status !== 410) throw err;
    known = new WeakMap();
    return put();
  }
}

/** 저장·삭제·목록이 서로 앞지르지 않게 차례로 */
let queue: Promise<unknown> = Promise.resolve();
const inOrder = <R>(task: () => Promise<R>): Promise<R> => {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
};

/** 브라우저에 두었다가 서버로 옮긴 시각 — 열려 있는 화면이 자기가 옮긴 것을 남이 고친 것으로 보지 않게 */
const moved = new Map<string, number>();

const dropLocal = (id: string) => withStore(STORES.handoff, "readwrite", (s) => void s.delete(id));

/** copied: 다른 PC에서 먼저 저장한 것이 있어 새 임시저장으로 따로 남겼는지 */
async function sendOrCopy<T extends Photos>(id: string, work: T, uploaded: boolean, baseAt: number) {
  try {
    return { draft: await send(id, work, uploaded, baseAt), copied: false };
  } catch (err) {
    if (!(err instanceof DraftError) || err.status !== 409) throw err;
    return { draft: await send(uid(), work, uploaded, 0), copied: true };
  }
}

/** 서버에 저장한다. 실패하면 이 브라우저에 보관하고 draft를 null로 돌려준다 (그것도 안 되면 예외) */
export const saveMarketDraft = <T extends Photos>(id: string, work: T, uploaded: boolean, baseAt: number) =>
  inOrder(async () => {
    try {
      const saved = await sendOrCopy(id, work, uploaded, Math.max(baseAt, moved.get(id) ?? 0));
      await dropLocal(id).catch(() => {});
      return saved;
    } catch (err) {
      console.error("[임시저장]", err);
      const local: LocalDraft<T> = { id, kind: "marketDraft", createdAt: Date.now(), uploaded, baseAt, data: work };
      await withStore(STORES.handoff, "readwrite", (s) => void s.put(local));
      return { draft: null, copied: false };
    }
  });

/** 목록. 이 브라우저에만 남아 있던 것이 있으면 먼저 서버로 옮긴다 */
export const listMarketDrafts = <T extends Photos>() =>
  inOrder(async () => {
    const local = (await getAll<LocalDraft<T>>(STORES.handoff).catch(() => [])).filter((x) => x.kind === "marketDraft");
    for (const d of local) {
      try {
        const { draft, copied } = await sendOrCopy(d.id, d.data, d.uploaded, d.baseAt ?? 0);
        if (!copied) moved.set(d.id, draft.createdAt);
        await dropLocal(d.id);
      } catch (err) {
        console.error("[임시저장 옮기기]", err); // 브라우저에 그대로 두고 다음에 다시
      }
    }
    return api<MarketDraft<T>[]>("market-drafts");
  });

/** 임시저장한 내용과 사진을 함께 불러온다 */
export async function loadMarketDraft<T extends Photos>(d: MarketDraft<T>): Promise<T> {
  const load = (paths: string[]) =>
    Promise.all(
      paths.map(async (p) => {
        const res = await fetch(`/api/lever/storage/${p}`);
        if (!res.ok) throw new Error("임시저장한 사진을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.");
        const blob = await res.blob();
        const file = new File([blob], p.split("/").pop()!, { type: blob.type });
        known.set(file, p);
        return file;
      }),
    );
  const [main, extra, detail] = await Promise.all(GROUPS.map((g) => load(d.photos[g])));
  return { ...d.data, main, extra, detail } as unknown as T;
}

export const removeMarketDraft = (id: string) => inOrder(() => api(`market-drafts/${id}`, "DELETE"));
