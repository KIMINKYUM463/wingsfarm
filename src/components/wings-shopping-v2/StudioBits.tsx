'use client';

/** 휴대폰 모양 틀 (카메라 홈·홈 바는 테두리 여백에 둬서 화면을 가리지 않음) */
export function PhoneFrame({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  return (
    <PhoneShell className={className}>
      <img src={src} alt={alt} className="aspect-[9/16] w-full rounded-[1.6rem] bg-black object-cover" />
    </PhoneShell>
  );
}

/** 같은 휴대폰 테두리에 화면(영상 등)을 직접 넣는 버전 */
export function PhoneShell({ children, className = '', style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div style={style} className={`mx-auto w-full max-w-[290px] rounded-[2.6rem] bg-[#16181d] px-2.5 pb-3 pt-2.5 shadow-[0_24px_48px_-20px_rgba(0,0,0,0.55)] ring-1 ring-black/40 ${className}`}>
      <div className="mb-2 flex justify-center" aria-hidden>
        <span className="h-[18px] w-24 rounded-full bg-black ring-1 ring-white/5" />
      </div>
      {children}
      <div className="mt-2.5 flex justify-center" aria-hidden>
        <span className="h-1 w-24 rounded-full bg-white/40" />
      </div>
    </div>
  );
}

/** 소리 막대가 오르내리는 작은 애니메이션 (음성 만드는 중 표시용) */
export function VoiceBars({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex h-4 items-end gap-[3px] ${className}`} aria-hidden>
      <style>{`
        @keyframes vb-bounce { 0%, 100% { transform: scaleY(0.3); } 50% { transform: scaleY(1); } }
        @media (prefers-reduced-motion: reduce) { .vb-bar { animation: none !important; transform: scaleY(0.6) !important; } }
      `}</style>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="vb-bar w-[3px] origin-bottom rounded-full bg-amber" style={{ height: '100%', animation: `vb-bounce 0.9s ease-in-out ${i * 0.12}s infinite` }} />
      ))}
    </span>
  );
}

/** 음성 생성 진행 패널: 상아색 종이 위 숲색 번호판 + 지금 녹음하는 문장(읽힌 만큼 진해짐) + 파형 */
export function VoiceGeneratingPanel({ current, total, text }: { current: number; total: number; text?: string }) {
  const pct = total ? Math.round(((current - 1) / total) * 100) : 0;
  const line = (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
  const serif = 'font-[family-name:var(--font-serif-kr)]';
  return (
    <div role="status" aria-live="polite" className="grid overflow-hidden rounded-[6px] border border-[#d9d3c4] bg-[#f4f1ea] sm:grid-cols-[150px_minmax(0,1fr)]">
      <style>{`
        @keyframes vg-wave { 0%, 100% { transform: scaleY(.2); } 50% { transform: scaleY(1); } }
        @keyframes vg-read { from { background-position: 100% 0; } to { background-position: 0 0; } }
        .vg-wave { animation: vg-wave 1.1s ease-in-out infinite; transform-origin: center; }
        .vg-read { background: linear-gradient(90deg, #14201a 0 50%, #b9b4a6 50% 100%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: vg-read 3.4s linear infinite; }
        @media (prefers-reduced-motion: reduce) { .vg-wave, .vg-read { animation: none !important; } .vg-read { color: #14201a; } }
      `}</style>
      {/* 번호판 */}
      <div className="flex flex-col justify-between bg-[#1f3326] p-5 text-white">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-[#d4b46a]">녹음 중</p>
        <p className={`${serif} mt-4 text-[44px] font-bold leading-none tabular-nums tracking-[-0.04em]`}>
          {String(current).padStart(2, '0')}<span className="text-[18px] text-white/40"> / {String(total).padStart(2, '0')}</span>
        </p>
        <span className="mt-4 flex h-6 items-center gap-[3px]" aria-hidden>
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} className="vg-wave w-[2px] rounded-full bg-[#d4b46a]" style={{ height: `${35 + ((i * 41) % 65)}%`, animationDelay: `${(i % 7) * 0.12}s` }} />
          ))}
        </span>
      </div>
      {/* 문장 */}
      <div className="min-w-0 p-6">
        <p className="text-[13px] text-[#5f655e]">AI 성우가 {current}번 문장을 녹음하고 있어요</p>
        {line && <p className={`vg-read ${serif} mt-3 line-clamp-2 text-[21px] font-bold leading-snug tracking-[-0.02em]`}>“{line}”</p>}
        <div className="mt-6 flex items-center gap-1">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={`h-[3px] flex-1 transition-colors ${i < current - 1 ? 'bg-[#1f6b45]' : i === current - 1 ? 'bg-[#a07a32]' : 'bg-[#ddd7c9]'}`} />
          ))}
        </div>
        <p className="mt-2 text-[12px] tabular-nums text-[#5f655e]">{Math.max(0, pct)}% · 문장마다 몇 초씩 걸려요</p>
      </div>
    </div>
  );
}
