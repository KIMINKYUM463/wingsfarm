/**
 * 자동 발주 기록 저장소.
 * 내 PC·일반 서버: .data/auto-order.json · Vercel: Supabase 비공개 버킷(auto-order.json) — Vercel은 디스크에 못 쓴다.
 * Vercel은 요청마다 다른 서버가 받을 수 있어, 쓰는 작업은 버킷의 잠금 파일로 하나씩만 돌린다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { SupabaseStorage } from '../lever/supabaseStorage.ts';

export interface StoreBackend {
  read(): string | null | Promise<string | null>;
  write(text: string): void | Promise<void>;
  /** 여러 서버가 함께 쓰는 저장소만: 잠금을 얻으면 푸는 함수, 다른 작업이 돌고 있으면 null */
  lock?(): Promise<(() => Promise<void>) | null>;
}

/** 함수 최대 실행 시간(300초)보다 길어야 한다 — 이보다 오래된 잠금은 중간에 죽은 작업이 남긴 것 */
export const LOCK_STALE_MS = 6 * 60_000;

export const NEED_SUPABASE = 'Vercel에서 자동 발주를 쓰려면 Supabase를 연결해 주세요. Vercel 환경변수에 SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY를 넣고 다시 배포하면 돼요.';

/** 동기로 읽고 써서 같은 서버 안에서는 읽기-고치기-쓰기 사이에 다른 요청이 끼어들지 않는다 */
export function localStore(file: string): StoreBackend {
  return {
    read: () => (existsSync(file) ? readFileSync(file, 'utf8') : null),
    write: (text) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    },
  };
}

export function remoteStore(storage: Pick<SupabaseStorage, 'read' | 'write' | 'create' | 'remove'>, now = Date.now, dir = '', base = 'auto-order'): StoreBackend {
  const NAME = `${dir}${base}.json`;
  const LOCK = `${dir}${base}.lock`;
  return {
    read: async () => (await storage.read(NAME))?.toString('utf8') ?? null,
    write: (text) => storage.write(NAME, text),
    async lock() {
      const take = () => storage.create(LOCK, String(now()));
      if (!(await take())) {
        const at = Number((await storage.read(LOCK))?.toString('utf8'));
        if (now() - at < LOCK_STALE_MS) return null;
        await storage.remove(LOCK);
        if (!(await take())) return null;
      }
      return () => storage.remove(LOCK);
    },
  };
}

/** Supabase 없는 Vercel: 화면은 열리고, 저장할 때 안내한다 */
export const unavailableStore: StoreBackend = {
  read: () => null,
  write: () => {
    throw new Error(NEED_SUPABASE);
  },
  lock: async () => {
    throw new Error(NEED_SUPABASE);
  },
};
