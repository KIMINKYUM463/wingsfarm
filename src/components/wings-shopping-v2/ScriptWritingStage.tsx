'use client';
import { useEffect, useMemo, useState } from 'react';
import { frameUrl } from '@/lib/wings-shopping-v2/client';
import { remixScriptTemplate } from '@/lib/shotform-remix-script-templates';
import type { Project } from '@/lib/wings-shopping-v2/types';
import { ROLE_LABEL } from './SsulPanel';

/** 공식을 모를 때 보여 줄 기본 흐름 */
const DEFAULT_STEPS = [
  { role: 'hook', purpose: '첫 3초에 스크롤을 멈추게 할 문장을 고르는 중' },
  { role: 'setup', purpose: '시청자가 공감할 상황을 깔고 있어요' },
  { role: 'product_intro', purpose: '상품이 등장할 순간을 잡는 중' },
  { role: 'proof', purpose: '믿게 만드는 장면과 근거를 붙이는 중' },
  { role: 'cta', purpose: '마지막에 행동하게 만드는 한마디를 다듬는 중' },
];

/**
 * 대본 쓰는 중: 왼쪽 휴대폰에서 고른 장면이 넘어가며 지금 쓰는 문장 역할이 타자처럼 찍히고,
 * 오른쪽에는 대본 공식의 흐름이 한 칸씩 채워진다. (서버 진행률이 거칠어서 단계는 경과 시간으로 보여 줌)
 */
export default function ScriptWritingStage({ project, progress }: { project: Project; progress?: number }) {
  const steps = useMemo(() => {
    if (project.mode === 'remix') return remixScriptTemplate(project.scriptTemplateId).steps.map((s) => ({ role: s.role, purpose: s.purpose }));
    return DEFAULT_STEPS;
  }, [project.mode, project.scriptTemplateId]);
  const frames = useMemo(() => project.clips.filter((c) => !c.excluded).slice(0, 8).map((c) => frameUrl(project.id, c.id)), [project.clips, project.id]);
  const product = project.analysis?.productName;

  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 120);
    return () => clearInterval(t);
  }, []);
  const sec = (now - start) / 1000;
  // 약 30초 동안 흐름을 한 칸씩 (끝나도 마지막 칸에서 기다림)
  const per = 30 / steps.length;
  const active = Math.min(steps.length - 1, Math.floor(sec / per));
  const within = Math.min(1, (sec - active * per) / per);
  const cur = steps[active]!;
  const typed = cur.purpose.slice(0, Math.ceil(cur.purpose.length * Math.min(1, within * 1.6)));
  const frame = frames.length ? frames[Math.floor(sec / 2.2) % frames.length] : null;
  const pct = typeof progress === 'number' && progress > 0.3 ? Math.max(progress, sec / 40) : Math.min(0.95, sec / 40);

  const serif = 'font-[family-name:var(--font-serif-kr)]';
  return (
    <div role="status" aria-live="polite" className="grid overflow-hidden rounded-[6px] border border-[#d9d3c4] bg-[#f4f1ea] md:grid-cols-[240px_minmax(0,1fr)]">
      <style>{`
        @keyframes ws-caret { 50% { opacity: 0; } }
        @keyframes ws-fade { from { opacity: 0; } to { opacity: 1; } }
        .ws-caret { animation: ws-caret 1s step-end infinite; }
        .ws-fade { animation: ws-fade .9s ease both; }
        @media (prefers-reduced-motion: reduce) { .ws-caret, .ws-fade { animation: none !important; } }
      `}</style>

      {/* 원고지: 장면이 넘어가고 지금 쓰는 문장 역할이 타자처럼 찍힘 */}
      <div className="bg-[#1f3326] p-6">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-[#d4b46a]">대본 집필 · {Math.floor(sec)}초</p>
        <div className="relative mt-4 aspect-[4/5] overflow-hidden rounded-[4px] bg-[#2a3f31]">
          {frame && <img key={frame} src={frame} alt="" className="ws-fade absolute inset-0 h-full w-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-t from-[#1f3326] via-[#1f3326]/20 to-transparent" />
          <span className="absolute left-3 top-3 rounded-full bg-[#f4f1ea] px-2.5 py-0.5 text-[11px] font-bold text-[#14201a]">{ROLE_LABEL[cur.role] ?? cur.role}</span>
          <p className={`${serif} absolute inset-x-4 bottom-4 text-[15px] font-bold leading-snug text-white`}>
            {typed}<span className="ws-caret ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] bg-[#d4b46a]" />
          </p>
        </div>
      </div>

      <div className="min-w-0 p-6 md:p-8">
        <p className="text-[13px] text-[#5f655e]">AI 작가가 대본을 쓰고 있어요</p>
        <h3 className={`${serif} mt-1 text-[24px] font-bold leading-snug tracking-[-0.03em] text-[#14201a]`}>
          {product ? <>「{product}」 장면에 맞춰 한 문장씩</> : '장면에 맞춰 한 문장씩 쓰는 중'}
        </h3>

        {/* 공식 흐름 */}
        <ol className="mt-6 border-t border-[#d9d3c4]">
          {steps.map((s, i) => {
            const done = i < active;
            const on = i === active;
            return (
              <li key={i} className={`relative flex items-center gap-3 border-b border-[#d9d3c4] py-3 text-[14px] ${done ? 'text-[#14201a]' : on ? 'font-bold text-[#14201a]' : 'text-[#a9a597]'}`}>
                <span className={`${serif} w-6 text-[12px] font-bold tabular-nums text-[#a07a32]`}>{done ? '✓' : String(i + 1).padStart(2, '0')}</span>
                {ROLE_LABEL[s.role] ?? s.role}
                {on && <span className="ml-auto text-[12px] font-normal text-[#1f6b45]">쓰는 중</span>}
                {on && <span aria-hidden className="absolute -bottom-px left-0 h-[2px] bg-[#1f6b45] transition-[width] duration-200" style={{ width: `${within * 100}%` }} />}
              </li>
            );
          })}
        </ol>

        <div className="mt-6 h-[3px] overflow-hidden rounded-full bg-[#ddd7c9]">
          <div className="h-full bg-[#1f6b45] transition-[width] duration-700" style={{ width: `${Math.round(pct * 100)}%` }} />
        </div>
        <p className="mt-2 text-[12px] text-[#5f655e]">보통 20~40초 걸려요. 다 쓰면 문장마다 장면이 붙은 대본이 나타나요.</p>
      </div>
    </div>
  );
}
