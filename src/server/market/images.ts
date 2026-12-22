/**
 * 마켓에 올릴 이미지를 공개 주소로 만든다 — 쿠팡은 주소를 받아 직접 내려받고, 네이버는 자기 서버에 올린 주소만 받는다.
 * 1) 스마트스토어 키가 있으면 네이버에 올려 그 주소를 두 마켓 모두에 쓴다.
 * 2) 없으면 Supabase 공개 버킷(market-images)에 올린다.
 */
import { randomBytes } from 'node:crypto';
import { isPublicSupabaseKey, PUBLIC_SUPABASE_KEY_MESSAGE } from '../../lib/envFile.ts';
import { supabaseConfig } from '../lever/supabaseStorage.ts';
import { naverConfigured, naverUploadImages } from './naver.ts';

export type ImageFile = { name: string; data: Buffer; type: string };

const BUCKET = 'market-images';

async function supabasePublicUrls(files: ImageFile[]) {
  const cfg = supabaseConfig();
  if (!cfg) return null;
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
  const urls: string[] = [];
  for (const f of files) {
    const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg';
    const key = `${day}/${randomBytes(8).toString('hex')}.${ext}`;
    const res = await fetch(`${base}/object/${BUCKET}/${key}`, { method: 'POST', headers: { ...auth, 'Content-Type': f.type, 'x-upsert': 'true' }, body: new Uint8Array(f.data) });
    if (!res.ok) throw new Error(`이미지 올리기 실패 (Supabase ${res.status}): ${(await res.text()).slice(0, 120)}`);
    urls.push(`${base}/object/public/${BUCKET}/${key}`);
  }
  return urls;
}

export async function publicImageUrls(files: ImageFile[]) {
  if (!files.length) return [];
  if (naverConfigured()) return naverUploadImages(files);
  const urls = await supabasePublicUrls(files);
  if (urls) return urls;
  throw new Error('쿠팡은 인터넷에서 열리는 이미지 주소가 필요해요. 설정 → 연결 상태에 스마트스토어 키 또는 Supabase 저장소를 넣어 주세요.');
}
