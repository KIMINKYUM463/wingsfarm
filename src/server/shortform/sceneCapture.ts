/**
 * 레퍼런스 장면 전환 캡처 — Python scene_capture.py 를 호출한다.
 * (yt-dlp + ffmpeg scene detect → scene_NN.jpg + 실측 초)
 */
import { childEnv } from '@/server/member/context';
import 'server-only';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readBinary, writeData } from '@/server/lever/store';

export type CapturedScene = {
  index: number;
  t0: number;
  t1: number;
  seconds: number;
  file: string;
  keyframe: string;
};

function pythonBin() {
  const local = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Python', 'Python312', 'python.exe')
    : '';
  if (local && existsSync(local)) return local;
  return process.platform === 'win32' ? 'python' : 'python3';
}

function studioRoot() {
  return path.join(process.cwd(), 'shortform', 'studio');
}

export function loadCapturedScenes(vid: string): CapturedScene[] | null {
  const file = path.join(studioRoot(), 'data', 'frames', vid, 'scenes.json');
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as CapturedScene[];
  } catch {
    return null;
  }
}

export function keyframeAbsPath(keyframe: string): string | null {
  if (!keyframe) return null;
  const abs = path.join(studioRoot(), 'data', 'frames', ...keyframe.split('/'));
  return existsSync(abs) ? abs : null;
}

/** 배포 서버(Vercel)에는 파이썬 도구·yt-dlp 가 없고 폴더도 읽기 전용이라, 장면 사진은 저장소에 둔다 */
export const FRAMES_STORE = 'shortform/frames';
export const readStoredFrame = (rel: string) => readBinary(`${FRAMES_STORE}/${rel}`);

const THUMBS = ['frame0', 'maxres1', 'maxres2', 'maxres3', 'oar2'];

/**
 * 영상을 받지 못할 때: 유튜브가 공개하는 장면 사진(최대 5장)으로 구간을 균등하게 나눈다.
 * scene_capture.py build_from_youtube_thumbs 와 같은 결과를 Node 로 만든다.
 */
export async function captureFromThumbs(vid: string, length = 0): Promise<CapturedScene[]> {
  if (!/^[\w-]{11}$/.test(vid)) throw new Error('유튜브 영상 id가 아니에요');
  const tiles: Buffer[] = [];
  for (const name of THUMBS) {
    try {
      const res = await fetch(`https://i.ytimg.com/vi/${vid}/${name}.jpg`, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) continue;
      const img = await loadImage(Buffer.from(await res.arrayBuffer()));
      // 가로 사진이면 가운데를 세로(9:16)로 자른다
      const w = img.width > img.height ? Math.round((img.height * 9) / 16) : img.width;
      const canvas = createCanvas(540, 960);
      canvas.getContext('2d').drawImage(img, (img.width - w) / 2, 0, w, img.height, 0, 0, 540, 960);
      tiles.push(canvas.toBuffer('image/jpeg', 88));
    } catch {
      /* 그 장면은 건너뛴다 */
    }
  }
  if (tiles.length < 2) throw new Error('이 영상의 장면 사진을 가져오지 못했어요. 공개된 쇼츠 주소인지 확인해 주세요.');
  const each = Math.round(((length > 0 ? length : Math.max(8, tiles.length * 2.5)) / tiles.length) * 100) / 100;
  const scenes = await Promise.all(
    tiles.map(async (jpg, i) => {
      const file = `${vid}/scene_${String(i).padStart(2, '0')}.jpg`;
      await writeData(`${FRAMES_STORE}/${file}`, jpg);
      const t0 = Math.round(i * each * 100) / 100;
      return { index: i, t0, t1: Math.round((t0 + each) * 100) / 100, seconds: each, file, keyframe: file };
    }),
  );
  return scenes;
}

/** scene_capture.py 실행. 이미 캐시가 있으면 그걸 읽는다. 배포 서버에서는 장면 사진으로 바로 만든다. */
export function captureScenes(vid: string, force = false): Promise<CapturedScene[]> {
  if (process.env.VERCEL) return captureFromThumbs(vid);
  const cached = force ? null : loadCapturedScenes(vid);
  if (cached?.length) return Promise.resolve(cached);

  const script = path.join(studioRoot(), 'scene_capture.py');
  if (!existsSync(script)) return captureFromThumbs(vid);

  // 파이썬이 없거나 도구(Pillow 등)가 빠져 실패해도 장면 사진으로 이어 간다
  return runSceneCapture(script, vid, force).catch((err) => {
    console.warn('[shortform] scene_capture.py 실패 → 장면 사진으로', err);
    return captureFromThumbs(vid);
  });
}

function runSceneCapture(script: string, vid: string, force: boolean): Promise<CapturedScene[]> {
  return new Promise((resolve, reject) => {
    const args = [script, vid];
    if (force) args.push('--force');
    const child = spawn(/*turbopackIgnore: true*/ pythonBin(), args, {
      cwd: path.join(process.cwd(), 'shortform'),
      windowsHide: true,
      env: { ...childEnv(), PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (b: Buffer) => {
      out += b.toString('utf8');
    });
    child.stderr.on('data', (b: Buffer) => {
      err += b.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(err.trim().slice(-400) || `장면 캡처 실패 (code ${code})`));
        return;
      }
      try {
        const data = JSON.parse(out.trim()) as CapturedScene[];
        resolve(data);
      } catch {
        const again = loadCapturedScenes(vid);
        if (again?.length) resolve(again);
        else reject(new Error('장면 캡처 결과를 읽지 못했어요'));
      }
    });
  });
}

/** 분석 JSON scenes 에 실측 초·키프레임을 심는다. */
export function mergeCaptureIntoAnalysis(
  analysis: Record<string, unknown>,
  captured: CapturedScene[],
): Record<string, unknown> {
  const old = Array.isArray(analysis.scenes) ? (analysis.scenes as Array<Record<string, unknown>>) : [];
  const n = captured.length;
  const scenes = captured.map((sc, i) => {
    let src: Record<string, unknown> = {};
    if (old.length === n) src = old[i] ?? {};
    else if (old.length && n > 1) src = old[Math.min(old.length - 1, Math.round((i / (n - 1)) * (old.length - 1)))] ?? {};
    else if (old[0]) src = old[0];
    return {
      ...src,
      seconds: sc.seconds,
      t0: sc.t0,
      t1: sc.t1,
      keyframe: sc.keyframe,
      file: sc.file,
      measured: true,
      role: String(src.role || (i === 0 ? 'HOOK' : i === n - 1 ? 'CTA' : 'STEP')),
      label: String(src.label || ''),
      shot: String(src.shot || 'photo'),
      purpose: String(src.purpose || src.note || ''),
      text: String(src.text || ''),
      note: String(src.note || ''),
    };
  });
  return {
    ...analysis,
    scenes,
    capture: {
      mode: 'scene_detect',
      count: n,
      total: Math.round(captured.reduce((s, c) => s + c.seconds, 0) * 100) / 100,
    },
    frames: captured.map((s) => `${s.t0.toFixed(1)}–${s.t1.toFixed(1)}s`),
  };
}
