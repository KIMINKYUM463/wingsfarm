"use client";

import { create } from "zustand";
import type { ImageStatus } from "@/components/marketing/results";
import type { MarketingFormat, MarketingResult } from "@/lib/marketingAi";

/**
 * 마케팅 스튜디오 작업 상태.
 * 페이지 컴포넌트 밖(모듈)에 두어, 다른 메뉴로 갔다 와도 생성 중인 글·사진이 이어서 채워진다.
 * 새로고침하면 사라진다(결과는 보관함에 저장됨).
 */
export interface MarketingSession {
  threads: ThreadsPosting;
  /** 카드뉴스·검색광고 올리기 */
  posting: Posting;
  open: MarketingFormat | null;
  note: string;
  pending: boolean;
  error: string;
  result: MarketingResult | null;
  productImage: string;
  images: Record<number, string>;
  imageStatus: Record<number, ImageStatus>;
  archiveId: string | null;
  /** 새로 만들거나 닫을 때마다 +1 — 이전 요청의 늦은 응답이 새 결과를 덮지 않게 */
  run: number;
}

/** 쓰레드 올리기 진행 상태 — ids는 올라간 글 번호(순서대로), container는 게시 직전에 멈춘 글 */
export interface ThreadsPosting {
  busy: boolean;
  error: string;
  ids: string[];
  container?: string;
  url?: string;
}
/** done: 올린 것의 이름 (다시 눌러도 두 번 올리지 않게) */
export interface Posting {
  busy: boolean;
  error: string;
  done: string[];
  url?: string;
}
const NO_POSTING: Posting = { busy: false, error: "", done: [] };
const NO_THREADS: ThreadsPosting = { busy: false, error: "", ids: [] };

export const useMarketingSession = create<MarketingSession>(() => ({
  open: null,
  note: "",
  pending: false,
  error: "",
  result: null,
  productImage: "",
  images: {},
  imageStatus: {},
  archiveId: null,
  threads: NO_THREADS,
  posting: NO_POSTING,
  run: 0,
}));

export const setSession = useMarketingSession.setState;
export const getSession = useMarketingSession.getState;

/** 결과·사진을 비우고 run을 올린다 */
export const resetSessionResult = () =>
  setSession((s) => ({ result: null, error: "", pending: false, images: {}, imageStatus: {}, archiveId: null, threads: NO_THREADS, posting: NO_POSTING, run: s.run + 1 }));
