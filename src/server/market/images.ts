/**
 * 마켓에 올릴 이미지를 공개 주소로 만든다 — 쿠팡은 주소를 받아 자기 서버로 복사해 간다.
 * 1) 스마트스토어 키가 있으면 네이버에 올린다 (판매자 본인 계정, 지울 필요 없음).
 * 2) 없으면 Supabase 공개 버킷(market-images)에 잠깐 올리고, 쿠팡이 복사해 가면 remove()로 지운다.
 */
import { randomBytes } from 'node:crypto';
import { isPublicSupabaseKey, PUBLIC_SUPABASE_KEY_MESSAGE } from '../../lib/envFile.ts';
import { supabaseConfig } from '../lever/supabaseStorage.ts';
import { naverConfigured, naverUploadImages } from './naver.ts';

export type ImageFile = { name: string; data: Buffer; type: string };
export type PublicImages = { urls: string[]; remove: (() => Promise<void>) | null };
type TempFiles = { urls: string[]; remove: () => Promise<void> };

export const BUCKET = 'market-images';

export async function publicImages(files: ImageFile[]): Promise<PublicImages> {
  if (naverConfigured()) return { urls: await naverUploadImages(files), remove: null };
  if (!supabaseConfig()) throw new Error('쿠팡은 인터넷에서 열리는 이미지 주소가 필요해요. 설정 → 연결 상태에 Supabase 저장소 또는 스마트스토어 키를 넣어 주세요.');
  return tempFiles(files);
}

/** Supabase 공개 버킷에 잠깐 올린다. 다 쓰면 remove() */
export async function tempFiles(files: ImageFile[]): Promise<TempFiles> {
  const cfg = supabaseConfig();
  if (!cfg) throw new Error('인스타그램은 인터넷에서 열리는 파일 주소가 필요해요. 설정 → 연결 상태에 Supabase 저장소를 넣어 주세요.');
  if (isPublicSupabaseKey(cfg.key)) throw new Error(`이미지 저장소: ${PUBLIC_SUPABASE_KEY_MESSAGE}`);
  const base = `${cfg.url}/storage/v1`;
  const auth = { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` };
  // 공개 버킷이 없으면 만든다 (있으면 409)
  const made = await fetch(`${base}/bucket`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }) });
  if (!made.ok && made.status !== 409) {
    const why = await made.text();
    if (!/already exists|Duplicate/i.test(why)) throw new Error(`이미지 저장소를 만들지 못했어요 (Supabase ${made.status}): ${why.slice(0, 120)}`);
  }
  const day = new Date().toISOString().slice(0, 10);
  const keys: string[] = [];
  const remove = async () => {
    if (!keys.length) return;
    const res = await fetch(`${base}/object/${BUCKET}`, { method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: keys }) });
    if (!res.ok) console.error(`[market] 임시 사진 삭제 실패 (${res.status})`);
  };
  try {
    for (const f of files) {
      const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : f.type === 'video/mp4' ? 'mp4' : 'jpg';
      const key = `${day}/${randomBytes(8).toString('hex')}.${ext}`;
      const res = await fetch(`${base}/object/${BUCKET}/${key}`, { method: 'POST', headers: { ...auth, 'Content-Type': f.type }, body: new Uint8Array(f.data) });
      if (res.status === 413) throw new Error(`파일이 너무 커요 (${Math.ceil(f.data.length / 1048576)}MB). Supabase 저장소가 받는 크기를 넘었어요.`);
      if (!res.ok) throw new Error(`이미지 올리기 실패 (Supabase ${res.status}): ${(await res.text()).slice(0, 120)}`);
      keys.push(key);
    }
  } catch (err) {
    await remove().catch(() => {});
    throw err;
  }
  return { urls: keys.map((key) => `${base}/object/public/${BUCKET}/${key}`), remove };
}
