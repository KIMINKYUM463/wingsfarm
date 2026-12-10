'use client';
import { useEffect, useState } from 'react';

/** 품목명으로 시작한 프로젝트의 분석 로딩: 키워드 하나에 품목 정보 카드가 하나씩 모여 든다 */
const FACTS = ['산지', '제철 시기', '당도·맛', '식감', '고르는 법', '보관법', '가격대', '구매 고객', '셀링 포인트', '검색어'];
const STAGES = [
  { name: '품목 정보 모으기', at: 0 },
  { name: '산지·제철 확인하기', at: 8 },
  { name: '맛·식감·셀링 포인트 정리하기', at: 18 },
  { name: '영상 찾을 검색어 만들기', at: 30 },
];

export default function ItemLoading({ item, message }: { item: string; message?: string }) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const sec = Math.floor((now - start) / 1000);
  const found = Math.min(FACTS.length, 1 + Math.floor(sec / 3.5));
  const active = STAGES.reduce((k, s, i) => (sec >= s.at ? i : k), 0);
  const pct = Math.min(96, Math.round((1 - Math.exp(-sec / 22)) * 100));

  return (
    <div aria-live="polite" className="mt-2 grid overflow-hidden rounded-[6px] border border-[#d9d3c4] bg-[#f4f1ea] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <style>{`
        @keyframes il-in { from { opacity: 0; transform: translateY(8px) scale(.96); } to { opacity: 1; transform: none; } }
        @keyframes il-sweep { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
        .il-in { animation: il-in .5s cubic-bezier(.2,.8,.2,1) both; }
        .il-sweep { animation: il-sweep 2.2s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .il-in, .il-sweep { animation: none !important; } }
      `}</style>

      {/* 키워드 + 모여 드는 정보 */}
      <div className="relative bg-[#1f3326] p-7 md:p-9">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-[#d4b46a]">키워드 정보 수집</p>
        <p className="mt-3 font-[family-name:var(--font-serif-kr)] text-[clamp(2rem,4vw,3rem)] font-bold leading-tight tracking-[-0.03em] text-white">{item}</p>
        <div className="relative mt-4 h-px overflow-hidden bg-white/15">
          <span aria-hidden className="il-sweep absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-[#d4b46a] to-transparent" />
        </div>
        <ul className="mt-6 flex flex-wrap gap-2">
          {FACTS.map((f, i) => i < found ? (
            <li key={f} className="il-in rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[13px] font-semibold text-white">
              <span className="mr-1.5 text-[#d4b46a]">✓</span>{f}
            </li>
          ) : (
            <li key={f} className="rounded-full border border-dashed border-white/15 px-3 py-1.5 text-[13px] text-white/30">{f}</li>
          ))}
        </ul>
      </div>

      {/* 단계 */}
      <div className="p-7 md:p-9">
        <div className="flex items-baseline gap-3">
          <h3 className="font-[family-name:var(--font-serif-kr)] text-[22px] font-bold tracking-[-0.02em] text-[#14201a]">AI가 품목을 조사하고 있어요</h3>
          <span className="text-[13px] tabular-nums text-[#5f655e]">{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')} · 보통 30초~1분</span>
        </div>
        <div className="mt-5 h-[3px] overflow-hidden rounded-full bg-[#ddd7c9]">
          <div className="h-full bg-[#1f6b45] transition-[width] duration-700" style={{ width: `${pct}%` }} />
        </div>
        <ol className="mt-6 border-t border-[#d9d3c4]">
          {STAGES.map((s, i) => (
            <li key={s.name} className={`flex items-center gap-3 border-b border-[#d9d3c4] py-3 text-[14px] ${i < active ? 'text-[#14201a]' : i === active ? 'font-bold text-[#14201a]' : 'text-[#a9a597]'}`}>
              <span className="w-6 font-[family-name:var(--font-serif-kr)] text-[12px] font-bold tabular-nums text-[#a07a32]">{i < active ? '✓' : String(i + 1).padStart(2, '0')}</span>
              {s.name}
              {i === active && <span className="ml-auto text-[12px] font-normal text-[#1f6b45]">진행 중</span>}
            </li>
          ))}
        </ol>
        {message && <p className="mt-5 text-[13px] text-[#5f655e]">{message}</p>}
      </div>
    </div>
  );
}
