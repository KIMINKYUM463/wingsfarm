/**
 * 상품 사진을 안 올렸을 때 자동으로 한 장 구한다.
 * ① 예전에 직접 올린 같은 품목 사진 → ② 상업 이용 가능한 인터넷 사진(AI가 품목 확인) → ③ AI가 새로 그림
 */
import 'server-only';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { OPENAI_IMAGE_MODEL, OPENAI_MODEL, openaiClient } from '@/lib/server/openai';
import { fetchPublic } from '@/server/member/fetchPublic';
import { searchStockPhotos } from '@/server/lever/media/stock';
import { produceIdentity } from '@/server/lever/media/stockQuery';
import { REPLICATE_IMAGE, replicateToken, runReplicate } from '@/server/shortform/aiScene';
import { searchGoogleCcImages } from '@/server/shortform/ccMedia';

export type AutoPhotoSource = 'reuse' | 'web' | 'ai';

const MAX_BYTES = 15 * 1024 * 1024;

/** '제주 감귤 5kg' 과 '감귤' 을 같은 품목으로 본다. 모르는 품목은 수량만 뗀 이름이 같아야 한다. */
export function itemKey(name: string) {
  return (
    produceIdentity(name)?.look ||
    name.replace(/\d+(\.\d+)?\s*(kg|g|개입|개|과|박스|봉|팩|입|미|수)/gi, '').replace(/\s+/g, '')
  );
}

/** 어떤 형식이든 JPG(긴 변 2048 이하)로 맞춘다 */
async function toJpeg(buf: Buffer) {
  const img = await loadImage(buf);
  const scale = Math.min(1, 2048 / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  if (Math.min(w, h) < 400) throw new Error('사진이 너무 작아요');
  const canvas = createCanvas(w, h);
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  return canvas.toBuffer('image/jpeg', 92);
}

/** 확인할 AI가 없으면 인터넷 사진은 쓰지 않는다 (다른 품목이 섞이면 안 된다) */
async function looksRight(name: string, jpeg: Buffer) {
  const client = openaiClient();
  if (!client) return false;
  const res = await client.chat.completions.create({
    model: OPENAI_MODEL,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              `상품명 "${name}"을 파는 영상의 대표 사진으로 쓸 수 있나요? ` +
              '같은 품목이 또렷하게 보이는 실제 사진이고, 글자·로고·가격표·다른 업체 포장이 없어야 합니다. ' +
              '애매하면 false. JSON만: {"ok":true|false}',
          },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` } },
        ],
      },
    ],
    response_format: { type: 'json_object' },
  });
  return (JSON.parse(res.choices[0]?.message?.content || '{}') as { ok?: boolean }).ok === true;
}

async function fromWeb(name: string) {
  if (!openaiClient()) return null;
  const query = produceIdentity(name)?.queries[0] || name;
  const found = await Promise.allSettled([
    searchGoogleCcImages(query).then((hits) => hits.map((h) => h.link)),
    searchStockPhotos(query).then((photos) => photos.map((p) => p.url)),
  ]);
  const links = found.flatMap((r) => (r.status === 'fulfilled' ? r.value.slice(0, 3) : []));
  for (const link of links) {
    try {
      const jpeg = await toJpeg((await fetchPublic(link, MAX_BYTES)).data);
      if (await looksRight(name, jpeg)) return jpeg;
    } catch (err) {
      console.warn('[shortform] auto photo candidate', err instanceof Error ? err.message : err);
    }
  }
  return null;
}

async function fromReplicate(model: string, prompt: string) {
  const url = await runReplicate(model, { prompt, aspect_ratio: '1:1', output_format: 'jpg' });
  if (typeof url !== 'string') throw new Error('그림 주소를 받지 못했어요');
  return toJpeg((await fetchPublic(url, MAX_BYTES)).data);
}

/** 한 곳이 실패하면 다음 곳으로. 모두 실패하면 이유를 errors 에 남긴다. */
async function fromAi(name: string, errors: string[]) {
  const look = produceIdentity(name)?.look;
  const prompt =
    `Realistic smartphone product photo of the Korean food product "${name}"${look ? ` (${look})` : ''}, ` +
    'whole product clearly visible on a plain wooden table, natural daylight, no text, no logos, no watermark.';
  const makers: Array<[string, () => Promise<Buffer>]> = [];
  if (replicateToken()) {
    makers.push(['Replicate', () => fromReplicate(REPLICATE_IMAGE, prompt)]);
    makers.push(['Replicate 보조', () => fromReplicate('black-forest-labs/flux-schnell', prompt)]);
  }
  const client = openaiClient();
  if (client) {
    makers.push([
      'OpenAI',
      async () => {
        const res = await client.images.generate({ model: OPENAI_IMAGE_MODEL, prompt, size: '1024x1024' });
        const b64 = res.data?.[0]?.b64_json;
        if (!b64) throw new Error('그림을 받지 못했어요');
        return toJpeg(Buffer.from(b64, 'base64'));
      },
    ]);
  }
  for (const [label, make] of makers) {
    try {
      return await make();
    } catch (err) {
      console.warn('[shortform] auto photo ai', label, err);
      errors.push(`${label}: ${(err instanceof Error ? err.message : String(err)).slice(0, 90)}`);
    }
  }
  if (!makers.length) errors.push('Replicate 또는 OpenAI 키가 필요해요');
  return null;
}

export async function findAutoPhoto(
  name: string,
  /** 직접 올린 사진이 있는 다른 상품들 */
  ownPhotos: Array<{ name: string; load: () => Promise<Buffer | null> }>,
): Promise<{ buf: Buffer; source: AutoPhotoSource }> {
  name = name.replace(/머스켓/g, '머스캣');
  const key = itemKey(name);
  const same = ownPhotos.find((p) => itemKey(p.name.replace(/머스켓/g, '머스캣')) === key);
  const reused = same && (await same.load());
  if (reused) return { buf: reused, source: 'reuse' };

  const web = await fromWeb(name).catch((err) => {
    console.warn('[shortform] auto photo web', err);
    return null;
  });
  if (web) return { buf: web, source: 'web' };

  const errors: string[] = [];
  const ai = await fromAi(name, errors);
  if (ai) return { buf: ai, source: 'ai' };

  throw new Error(`사진을 자동으로 구하지 못했어요. 직접 한 장 올려 주세요 (원인: ${errors.join(' / ')})`);
}
