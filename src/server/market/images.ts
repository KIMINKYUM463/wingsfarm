/**
 * 쿠팡 대표 이미지 자리에 넣을 "사진 준비 중" 그림의 공개 주소.
 * 진짜 사진은 판매자가 쿠팡 윙에서 직접 올린다. 쿠팡 API는 대표 이미지 주소가 꼭 있어야 해서 이 그림 한 장만 쓴다.
 * Supabase가 있으면 공개 버킷의 같은 자리에 덮어써서 쌓이지 않고, 없으면 스마트스토어 키로 네이버에 올린다.
 */
import { isPublicSupabaseKey, PUBLIC_SUPABASE_KEY_MESSAGE } from '../../lib/envFile.ts';
import { supabaseConfig } from '../lever/supabaseStorage.ts';
import { naverConfigured, naverUploadImages } from './naver.ts';

export type ImageFile = { name: string; data: Buffer; type: string };

const BUCKET = 'market-images';
const FILE = 'placeholder.png';
/** 1000×1000 PNG */
const PLACEHOLDER = Buffer.from(
  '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',
  'base64',
);

export async function placeholderImageUrl() {
  const cfg = supabaseConfig();
  if (!cfg) {
    if (naverConfigured()) return (await naverUploadImages([{ name: FILE, data: PLACEHOLDER, type: 'image/png' }]))[0];
    throw new Error('쿠팡에 임시저장하려면 "사진 준비 중" 그림을 올려 둘 곳이 필요해요. 설정 → 연결 상태에 Supabase 저장소 또는 스마트스토어 키를 넣어 주세요.');
  }
  if (isPublicSupabaseKey(cfg.key)) throw new Error(`이미지 저장소: ${PUBLIC_SUPABASE_KEY_MESSAGE}`);
  const base = `${cfg.url}/storage/v1`;
  const auth = { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` };
  // 공개 버킷이 없으면 만든다 (있으면 409)
  const made = await fetch(`${base}/bucket`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }) });
  if (!made.ok && made.status !== 409) {
    const why = await made.text();
    if (!/already exists|Duplicate/i.test(why)) throw new Error(`이미지 저장소를 만들지 못했어요 (Supabase ${made.status}): ${why.slice(0, 120)}`);
  }
  const res = await fetch(`${base}/object/${BUCKET}/${FILE}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'image/png', 'x-upsert': 'true' }, body: new Uint8Array(PLACEHOLDER) });
  if (!res.ok) throw new Error(`이미지 올리기 실패 (Supabase ${res.status}): ${(await res.text()).slice(0, 120)}`);
  return `${base}/object/public/${BUCKET}/${FILE}`;
}
