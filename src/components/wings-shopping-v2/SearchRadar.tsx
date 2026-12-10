'use client';
import { useEffect, useState } from 'react';
import { PLATFORM_COLOR, PLATFORM_LABEL } from './ui';

const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'douyin', 'xiaohongshu'] as const;
const CHECKS = ['플랫폼마다 검색어 넣기', '쇼츠·릴스 길이 영상만 고르기', '같은 영상·중복 빼기', '썸네일 가져오기'];

/**
 * 같은 상품 영상을 찾는 동안: 왼쪽은 플랫폼 장부(지금 찾는 줄에 가는 진행선이 흐름),
 * 오른쪽은 결과가 들어올 밀착 인화지 칸이 차례로 현상되듯 밝아진다.
 */
export default function SearchRadar({ keywords, message }: { keywords: string[]; message?: string }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1100);
    return () => clearInterval(t);
  }, []);
  const kw = keywords.length ? keywords[tick % keywords.length] : '상품 이름';
  const active = tick % PLATFORMS.length;
  const step = Math.min(CHECKS.length - 1, Math.floor(tick / 4));

  return (
    <div aria-live="polite" className="overflow-hidden rounded-[6px] border border-[#d9d3c4] bg-[#f4f1ea]">
      <style>{`
        @keyframes sr-line { from { transform: scaleX(0); } to { transform: scaleX(1); } }
        @keyframes sr-dev { 0% { opacity: .25; } 50% { opacity: 1; } 100% { opacity: .25; } }
        @keyframes sr-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
        .sr-line { transform-origin: left; animation: sr-line 1.1s linear both; }
        .sr-dev { animation: sr-dev 2.6s ease-in-out infinite; }
        .sr-in { animation: sr-in .4s ease both; }
        @media (prefers-reduced-motion: reduce) { .sr-line, .sr-dev, .sr-in { animation: none !important; } }
      `}</style>

      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="p-6 md:p-9">
          <p className="text-[12px] font-semibold tracking-[0.2em] text-[#a07a32]">같은 품목 영상을 찾고 있어요</p>
          <p key={kw} className="sr-in mt-4 font-[family-name:var(--font-serif-kr)] text-[clamp(1.6rem,2.6vw,2.2rem)] font-bold leading-tight tracking-[-0.03em] text-[#14201a]">
            “{kw}”
          </p>

          <ul className="mt-7 border-t border-[#d9d3c4]">
            {PLATFORMS.map((p, i) => {
              const on = i === active;
              const done = i < active;
              return (
                <li key={p} className="relative flex items-center gap-3 border-b border-[#d9d3c4] py-3 text-[14px]">
                  <span className="h-2 w-2 rounded-full" style={{ background: PLATFORM_COLOR[p], opacity: on ? 1 : 0.45 }} />
                  <span className={on ? 'font-bold text-[#14201a]' : 'text-[#5f655e]'}>{PLATFORM_LABEL[p]}</span>
                  <span className="ml-auto text-[12px] tabular-nums text-[#5f655e]">{on ? '찾는 중' : done ? '확인함' : '대기'}</span>
                  {on && <span key={tick} aria-hidden className="sr-line absolute inset-x-0 -bottom-px h-[2px] bg-[#1f6b45]" />}
                </li>
              );
            })}
          </ul>

          <ol className="mt-6 space-y-2 text-[13px]">
            {CHECKS.map((s, i) => (
              <li key={s} className={`flex items-center gap-2.5 ${i <= step ? 'text-[#14201a]' : 'text-[#a9a597]'}`}>
                <span className="w-5 font-[family-name:var(--font-serif-kr)] text-[12px] font-bold tabular-nums text-[#a07a32]">{i < step ? '✓' : String(i + 1).padStart(2, '0')}</span>
                {s}
              </li>
            ))}
          </ol>
          {message && <p className="mt-5 text-xs text-[#5f655e]">{message}</p>}
        </div>

        {/* 밀착 인화지: 결과가 들어올 자리 */}
        <div className="bg-[#1f3326] p-5 md:p-7">
          <ul className="grid grid-cols-4 gap-2 sm:grid-cols-5">
            {[...Array(15)].map((_, i) => (
              <li key={i} className="sr-dev aspect-[9/16] rounded-[2px] bg-gradient-to-b from-[#3d5444] to-[#2a3f31]" style={{ animationDelay: `${(i % 5) * 0.18 + Math.floor(i / 5) * 0.45}s` }} />
            ))}
          </ul>
          <p className="mt-4 flex items-center justify-between text-[11px] tracking-[0.12em] text-white/50">
            <span>쇼츠 길이 영상만</span><span className="tabular-nums">{PLATFORM_LABEL[PLATFORMS[active]]}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
