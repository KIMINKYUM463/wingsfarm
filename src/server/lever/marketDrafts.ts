import 'server-only';
import { ApiError, badRequest } from './http';
import { expiresAt, listFiles, readJson, removeData, withLock, writeJson } from './store';

/**
 * 마켓 상품 등록 화면의 임시저장 — 상세페이지 초안과 같은 저장소라 어느 PC에서 들어와도 보인다 (회원 모드면 회원별 폴더).
 * 사진은 상세페이지와 같은 업로드 주소로 먼저 올리고, 여기에는 그 경로만 적는다.
 */
const DIR = 'market-drafts';
const GROUPS = ['main', 'extra', 'detail'] as const;
const PHOTO = /^uploads\/product\/[\w-]+\.\w+$/;
const MAX_JSON = 200_000;

type Photos = Record<(typeof GROUPS)[number], string[]>;
interface MarketDraftRecord {
  id: string;
  createdAt: number;
  uploaded: boolean;
  data: Record<string, unknown>;
  photos: Photos;
}

const fileOf = (id: string) => {
  if (!/^[\w-]{8,64}$/.test(id)) throw badRequest('잘못된 임시저장 번호입니다.');
  return `${DIR}/${id}.json`;
};
const pathsOf = (d: MarketDraftRecord | null) => (d ? GROUPS.flatMap((g) => d.photos[g]) : []);
const withExpiry = (d: MarketDraftRecord) => ({ ...d, expiresAt: expiresAt({ updatedAt: new Date(d.createdAt).toISOString() }) });

async function readAll() {
  const names = (await listFiles(DIR)).filter((f) => f.endsWith('.json'));
  const all = await Promise.all(names.map((f) => readJson<MarketDraftRecord | null>(`${DIR}/${f}`, null)));
  return all.filter((d): d is MarketDraftRecord => d !== null);
}

/** 다른 임시저장이 함께 쓰는 사진은 남긴다 */
async function dropPhotos(paths: string[]) {
  if (!paths.length) return;
  const used = new Set((await readAll()).flatMap(pathsOf));
  for (const p of paths) if (!used.has(p)) await removeData(`files/${p}`);
}

export const listMarketDrafts = async () => (await readAll()).sort((a, b) => b.createdAt - a.createdAt).map(withExpiry);

/** baseAt: 이 화면이 마지막으로 본 저장 시각. 그 뒤 다른 PC에서 저장했으면 덮어쓰지 않고 409 */
export const saveMarketDraft = (id: string, body: { data?: unknown; photos?: Partial<Photos>; uploaded?: unknown; baseAt?: unknown }) =>
  withLock(DIR, async () => {
    const file = fileOf(id);
    const { data } = body;
    if (!data || typeof data !== 'object' || Array.isArray(data) || JSON.stringify(data).length > MAX_JSON) throw badRequest('임시저장할 내용이 올바르지 않습니다.');
    const photos = Object.fromEntries(GROUPS.map((g) => [g, body.photos?.[g] ?? []])) as Photos;
    if (GROUPS.some((g) => !Array.isArray(photos[g]) || photos[g].length > 100 || photos[g].some((p) => typeof p !== 'string' || !PHOTO.test(p)))) throw badRequest('사진 경로가 올바르지 않습니다.');

    const before = await readJson<MarketDraftRecord | null>(file, null);
    if (before && before.createdAt !== body.baseAt) throw new ApiError(409, '다른 PC에서 먼저 저장했어요.');
    const record: MarketDraftRecord = { id, createdAt: Date.now(), uploaded: body.uploaded === true, data: data as Record<string, unknown>, photos };
    const wanted = pathsOf(record);
    if (wanted.length) {
      const stored = new Set(await listFiles('files/uploads/product'));
      if (wanted.some((p) => !stored.has(p.split('/').pop()!))) throw new ApiError(410, '사진을 다시 올려야 해요.');
    }
    await writeJson(file, record);
    await dropPhotos(pathsOf(before).filter((p) => !wanted.includes(p)));
    return withExpiry(record);
  });

export const removeMarketDraft = (id: string) =>
  withLock(DIR, async () => {
    const file = fileOf(id);
    const before = await readJson<MarketDraftRecord | null>(file, null);
    await removeData(file);
    await dropPhotos(pathsOf(before));
    return { id };
  });

/** Supabase에 둔 임시저장은 마지막 저장부터 3일 뒤 지운다 */
export async function sweepMarketDrafts(now: number) {
  for (const d of await readAll()) {
    if (Date.parse(expiresAt({ updatedAt: new Date(d.createdAt).toISOString() }, true)!) <= now) await removeMarketDraft(d.id);
  }
}
