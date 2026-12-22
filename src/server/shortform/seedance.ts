/**
 * 농부 소개 영상 — ByteDance Seedance 2.5 (Replicate).
 * 농부는 글로만 설명하고 상품 사진만 참고 이미지로 넣어 농부가 대사하는 세로 영상을 만든다.
 * 목소리는 모델이 같이 만든다. 호출측은 이 오디오를 지우지 않는다.
 */
import { shortformProductsDir } from '@/server/member/context';
import 'server-only';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { produceIdentity } from '@/server/lever/media/stockQuery';
import { runReplicate, replicateToken } from '@/server/shortform/aiScene';

const SEEDANCE = 'bytedance/seedance-2.5';
/** 이미지 입력 기준 480p가 이 모델의 가장 싼 해상도(초당 약 $0.10). 720p는 약 $0.23. */
const SEEDANCE_RESOLUTION = '480p';

function clipDir(folder: string) {
  return path.join(shortformProductsDir(), folder, '_clips');
}

function asUrl(output: unknown): string {
  if (typeof output === 'string' && /^https?:\/\//.test(output)) return output;
  if (output && typeof output === 'object' && 'url' in output) {
    const url = String((output as { url?: unknown }).url || '');
    if (/^https?:\/\//.test(url)) return url;
  }
  throw new Error('시댄스 결과 주소를 읽지 못했어요');
}

async function download(url: string, dest: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`영상 다운로드 실패 ${res.status}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
}

function lookOf(product: Record<string, unknown>) {
  const name = String(product.name || '');
  return produceIdentity(name)?.look || name || 'fresh Korean farm produce';
}

/** 사람이 나온 사진을 넣으면 시댄스가 '실제 인물일 수 있다'(E005)며 막는다.
 * 그래서 사람은 글로만 설명하고, 상품 사진만 참고 이미지로 넣는다. */
async function seedancePerson(prompt: string, productImages: string[], duration: number): Promise<string> {
  try {
    return await seedanceOnce(prompt, productImages, duration);
  } catch (err) {
    // Replicate 쪽에서 중간에 끊긴 건(code: PA) 한 번 더 시도해요.
    if (!/interrupted|code: PA/i.test(String(err))) throw err;
    return seedanceOnce(prompt, productImages, duration);
  }
}

async function seedanceOnce(prompt: string, productImages: string[], duration: number) {
  return asUrl(
    await runReplicate(
      SEEDANCE,
      {
        prompt,
        reference_images: productImages.slice(0, 2),
        duration,
        aspect_ratio: '9:16',
        resolution: SEEDANCE_RESOLUTION,
        generate_audio: true,
      },
      150,
    ),
  );
}

function failReason(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  if (/E005|SensitiveContent|real person/i.test(msg)) return '시댄스가 실제 인물 사진으로 판단해 막았어요';
  return msg.slice(0, 160);
}

export type SeedanceResult = { path: string; seconds: number } | { error: string };

/** 시댄스는 4~15초 정수를 받는다. 장면 나레이션에 맞춰 그 안으로 자른다. */
export function seedanceSeconds(seconds: number) {
  return Math.max(4, Math.min(8, Math.round(seconds || 5)));
}

/**
 * 농부가 이 장면 대사를 말하는 클립.
 * 실패하면 { error } — 호출측이 산지 사진 영상으로 넘어가고 화면에 알린다.
 */
export async function generateFarmerScene(
  product: Record<string, unknown>,
  productFolder: string,
  photo: Buffer,
  script: string,
  seconds: number,
  sceneIndex: number,
  log?: (m: string) => Promise<void> | void,
  extra?: Buffer | null,
): Promise<SeedanceResult> {
  if (!replicateToken()) return { error: 'REPLICATE_API_TOKEN이 없어요' };
  const line = script.replace(/\*/g, '').trim().slice(0, 80) || '오늘 수확한 거예요.';
  const dur = seedanceSeconds(seconds);
  const sig = createHash('sha1').update(`ref|${line}|${dur}`).digest('hex').slice(0, 8);
  const dir = clipDir(productFolder);
  await mkdir(dir, { recursive: true });
  const out = path.join(dir, `farmer_s${sceneIndex}_${sig}_480.mp4`);
  if (existsSync(out)) {
    await log?.(`농부 소개 캐시: 장면${sceneIndex + 1}`);
    return { path: out, seconds: dur };
  }
  const produce = lookOf(product);
  const prompt =
    `Vertical smartphone video. A Korean farmer in their 50s with weathered hands and work clothes stands at a real farm ` +
    `in natural daylight, holding the produce shown in [Image1]: ${produce}. Keep the produce exactly as in [Image1]. ` +
    `The farmer looks into the phone camera and says in Korean, with matching lip movement, only this line: "${line}". ` +
    `Slight handheld motion, breeze in the leaves. No subtitles, no text, no watermark, no background music sting.`;
  try {
    await log?.(`시댄스 2.5 농부 소개 ${dur}초 · 480p (장면${sceneIndex + 1}, 수 분 걸릴 수 있어요)`);
    await download(await seedancePerson(prompt, productImages(photo, extra), dur), out);
    return { path: out, seconds: dur };
  } catch (err) {
    const error = failReason(err);
    await log?.(`농부 소개 실패: ${error}`);
    return { error };
  }
}

function productImages(photo: Buffer, extra?: Buffer | null) {
  const images = [`data:image/jpeg;base64,${photo.toString('base64')}`];
  if (extra?.length) images.push(`data:image/jpeg;base64,${extra.toString('base64')}`);
  return images;
}

export type UccWho = 'man' | 'woman';
export type UccRole = 'farmer' | 'fisher';

/** 한 편은 15초. 30초·720p는 초당 요금이 커서 쓰지 않는다. */
const UCC_SECONDS = 15;

/**
 * UCC 한 편. 한국 시니어 농부 또는 어부가 상품을 소개한다.
 * 길이는 15초, 해상도는 480p.
 */
export async function generateUccVideo(
  product: Record<string, unknown>,
  productFolder: string,
  photo: Buffer,
  script: string,
  who: UccWho,
  role: UccRole,
  log?: (m: string) => Promise<void> | void,
  extra?: Buffer | null,
): Promise<SeedanceResult> {
  if (!replicateToken()) return { error: 'REPLICATE_API_TOKEN이 없어요' };
  const line = script.replace(/\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 90) || '오늘 나온 상품을 소개할게요.';
  const person = who === 'woman' ? 'Korean woman in her 60s with grey hair tied back' : 'Korean man in his 60s with short grey hair';
  const place = role === 'fisher'
    ? 'on a small fishing boat at a Korean harbor, wearing a work jacket'
    : 'in a Korean field or orchard, wearing work clothes';
  const sig = createHash('sha1').update(`ref|${who}|${role}|${line}`).digest('hex').slice(0, 8);
  const dir = clipDir(productFolder);
  await mkdir(dir, { recursive: true });
  const out = path.join(dir, `ucc_${sig}_${UCC_SECONDS}_480.mp4`);
  if (existsSync(out)) {
    await log?.(`UCC 캐시 ${UCC_SECONDS}초 · 480p`);
    return { path: out, seconds: UCC_SECONDS };
  }
  const produce = lookOf(product);
  const prompt =
    `Vertical smartphone video. A ${person}, a senior ${role === 'fisher' ? 'fisherman' : 'farmer'} ${place}, weathered face, natural daylight, ` +
    `holding the produce shown in [Image1]: ${produce}. Keep the produce exactly as in [Image1]. ` +
    `They look into the phone and introduce the product in Korean for the full clip, with matching lip movement. ` +
    `They say: "${line}". If the line is short, keep introducing where it was ${role === 'fisher' ? 'caught' : 'grown'} and how fresh it looks until the video ends. ` +
    `Handheld, no subtitles, no text, no logo, no music sting.`;
  try {
    await log?.(`시댄스 2.5 UCC ${UCC_SECONDS}초 · 480p · ${who === 'woman' ? '여자' : '남자'} 시니어 (수 분 걸릴 수 있어요)`);
    await download(await seedancePerson(prompt, productImages(photo, extra), UCC_SECONDS), out);
    return { path: out, seconds: UCC_SECONDS };
  } catch (err) {
    const error = failReason(err);
    await log?.(`UCC 실패: ${error}`);
    return { error };
  }
}
