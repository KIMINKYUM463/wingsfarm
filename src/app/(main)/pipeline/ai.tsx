"use client";

import { useEffect, useRef, useState } from "react";

/** 윙스팜AI 자동화 공용: 어두운 AI 관제실 톤 + 애니메이션 조각 */

export const KEYFRAMES = `
@keyframes wf-up { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: none } }
@keyframes wf-spin { to { transform: rotate(360deg) } }
@keyframes wf-pulse { 0%,100% { opacity: .55; transform: scale(1) } 50% { opacity: 1; transform: scale(1.08) } }
@keyframes wf-scan { from { transform: translateX(-100%) } to { transform: translateX(260%) } }
@keyframes wf-flow { from { left: 0% } to { left: 100% } }
@keyframes wf-blink { 50% { opacity: 0 } }
@keyframes wf-dots { 0%, 80%, 100% { transform: translateY(0); opacity: .35 } 40% { transform: translateY(-4px); opacity: 1 } }
@keyframes wf-glow { 0%,100% { box-shadow: 0 0 0 0 rgba(52,211,153,.0), 0 0 28px -6px rgba(52,211,153,.55) } 50% { box-shadow: 0 0 0 6px rgba(52,211,153,.08), 0 0 44px -4px rgba(52,211,153,.75) } }
@keyframes wf-orbit { from { transform: rotate(0) translateX(15px) rotate(0) } to { transform: rotate(360deg) translateX(15px) rotate(-360deg) } }
.wf-up { animation: wf-up .55s cubic-bezier(.2,.8,.2,1) both }
.wf-caret::after { content: ""; display: inline-block; width: 2px; height: 1em; margin-left: 2px; vertical-align: -2px; background: #34d399; animation: wf-blink 1s step-end infinite }
@media (prefers-reduced-motion: reduce) { .wf-up, .wf-anim { animation: none !important } }
`;

/** AI 코어: 숨 쉬는 구슬 + 도는 점 */
export function AiOrb({ size = 36, busy = false }: { size?: number; busy?: boolean }) {
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} aria-hidden>
      <span className="wf-anim absolute inset-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,#a7f3d0,#10b981_45%,#064e3b_80%)]" style={{ animation: "wf-pulse 2.4s ease-in-out infinite" }} />
      <span className="absolute inset-[22%] rounded-full bg-white/30 blur-[2px]" />
      {busy && <span className="wf-anim absolute size-1.5 rounded-full bg-amber-400 shadow-[0_0_8px_#f59e0b]" style={{ animation: "wf-orbit 1.4s linear infinite" }} />}
    </span>
  );
}

/** 유리 카드 */
export const Glass = ({ children, className = "", style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) => (
  <div style={style} className={`rounded-3xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(20,40,30,.04),0_24px_48px_-32px_rgba(20,60,40,.28)] backdrop-blur-xl ${className}`}>{children}</div>
);

/** 글자가 한 자씩 써지는 문장 */
export function Typewriter({ text, speed = 18, onDone, className = "" }: { text: string; speed?: number; onDone?: () => void; className?: string }) {
  const [n, setN] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    setN(0);
    let i = 0;
    const t = setInterval(() => {
      i += Math.max(1, Math.round(text.length / 180));
      setN(Math.min(i, text.length));
      if (i >= text.length) { clearInterval(t); done.current?.(); }
    }, speed);
    return () => clearInterval(t);
  }, [text, speed]);
  return <span className={`${n < text.length ? "wf-caret" : ""} ${className}`}>{text.slice(0, n)}</span>;
}

/**
 * AI 작업 기록: 줄마다 스피너 → ✓ 로 바뀌며 진행, 위에는 훑는 진행 막대. 다 끝나면 onDone.
 * key 를 바꾸면 처음부터 다시 돈다.
 */
export function AiRun({ title, lines, onDone, ms = 650 }: { title: string; lines: string[]; onDone?: () => void; ms?: number }) {
  const [i, setI] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (i >= lines.length) { const t = setTimeout(() => done.current?.(), 250); return () => clearTimeout(t); }
    const t = setTimeout(() => setI((x) => x + 1), ms);
    return () => clearTimeout(t);
  }, [i, lines.length, ms]);
  const pct = Math.round((i / lines.length) * 100);
  const busy = i < lines.length;
  return (
    <Glass className="overflow-hidden p-5">
      <div className="flex items-center gap-3">
        <AiOrb busy={busy} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-stone-900">{title}</p>
          <p className="text-xs text-emerald-700/80">{busy ? "AI가 작업하고 있어요" : "분석 완료"}</p>
        </div>
        <span className="font-mono text-sm font-bold tabular-nums text-emerald-700">{pct}%</span>
      </div>
      <div className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-stone-100">
        <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-[width] duration-500" style={{ width: `${pct}%` }} />
        {busy && <span className="wf-anim absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent" style={{ animation: "wf-scan 1.1s linear infinite" }} />}
      </div>
      <ul className="mt-4 space-y-1.5 font-mono text-[12.5px]">
        {lines.map((l, k) => (
          <li key={l} className={`flex items-center gap-2 transition-opacity ${k <= i ? "opacity-100" : "opacity-25"}`}>
            {k < i ? <span className="text-emerald-400">✓</span> : k === i ? <span className="wf-anim inline-block size-3 rounded-full border-2 border-emerald-300 border-t-transparent" style={{ animation: "wf-spin .7s linear infinite" }} /> : <span className="text-stone-300">·</span>}
            <span className={k < i ? "text-stone-700" : k === i ? "text-stone-900" : "text-stone-400"}>{l}</span>
          </li>
        ))}
      </ul>
    </Glass>
  );
}

/** 점수 링 (0~100) */
export function Ring({ value, size = 56, label }: { value: number; size?: number; label?: string }) {
  const [v, setV] = useState(0);
  useEffect(() => { const t = setTimeout(() => setV(value), 80); return () => clearTimeout(t); }, [value]);
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(20,40,30,.08)" strokeWidth="5" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#wfg)" strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} style={{ transition: "stroke-dashoffset 1.2s cubic-bezier(.2,.8,.2,1)" }} />
        <defs><linearGradient id="wfg" x1="0" x2="1"><stop offset="0" stopColor="#10b981" /><stop offset="1" stopColor="#f59e0b" /></linearGradient></defs>
      </svg>
      <span className="absolute text-center leading-none">
        <span className="block text-[15px] font-extrabold tabular-nums text-stone-900">{value}</span>
        {label && <span className="mt-0.5 block text-[9px] font-semibold text-stone-500">{label}</span>}
      </span>
    </span>
  );
}

/** 가로 막대 (값이 차오름) */
export function Bar({ label, value, tone = "emerald" }: { label: string; value: number; tone?: "emerald" | "amber" | "sky" }) {
  const [v, setV] = useState(0);
  useEffect(() => { const t = setTimeout(() => setV(value), 120); return () => clearTimeout(t); }, [value]);
  const color = tone === "amber" ? "from-amber-300 to-amber-500" : tone === "sky" ? "from-sky-300 to-sky-500" : "from-emerald-300 to-emerald-500";
  return (
    <div>
      <div className="flex justify-between text-[11px] text-stone-600"><span>{label}</span><span className="tabular-nums text-stone-800">{value}</span></div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-100">
        <div className={`h-full rounded-full bg-gradient-to-r ${color}`} style={{ width: `${v}%`, transition: "width 1.1s cubic-bezier(.2,.8,.2,1)" }} />
      </div>
    </div>
  );
}

/** 숫자가 올라가거나 내려가며 바뀜 */
export function CountTo({ value, format = (n: number) => n.toLocaleString("ko-KR") }: { value: number; format?: (n: number) => string }) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 700);
      setV(Math.round(a + (value - a) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(v)}</>;
}

/** 0부터 시작해 무작위 아닌 고정 값 (같은 품목은 늘 같은 점수) */
export const seeded = (s: string, min: number, max: number) => {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return min + (Math.abs(h) % (max - min + 1));
};
