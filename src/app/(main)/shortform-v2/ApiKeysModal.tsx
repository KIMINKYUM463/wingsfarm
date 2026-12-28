'use client';
import { useEffect, useState } from 'react';

export const TIKHUB_STORAGE = 'shotform_tikhub_api_key';

/** API 설정: 키는 이 브라우저에만 저장. TikHub 는 v2 요청 헤더로(browser-keys.ts), Vmake 는 렌더 요청 본문으로 보낸다 */
const FIELDS = [
  { id: TIKHUB_STORAGE, group: 'TikHub', label: 'API 키', help: '유튜브·틱톡·더우인·샤오홍슈에서 같은 품목 영상을 찾을 때 써요.', link: 'https://user.tikhub.io/dashboard/api' },
  { id: 'shotform_vmake_api_key', group: 'Vmake', label: 'API Key', help: '유료 글자 지우기(중국어 자막 깨끗이 제거)에 써요. 글자 없는 장면만 고르면 쓰지 않아 과금되지 않아요.', link: 'https://vmake.ai' },
  { id: 'shotform_vmake_secret_access_key', group: 'Vmake', label: 'Secret Access Key', help: '', link: '' },
] as const;
const GROUPS = ['TikHub', 'Vmake'] as const;
export const isStored = (id: string) => typeof window !== 'undefined' && !!localStorage.getItem(id)?.trim();

type Check = { ok: boolean; message: string; balance?: number | null } | 'busy' | null;

export function ApiKeysModal({ onClose }: { onClose: (tikhubSaved: boolean) => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [had, setHad] = useState<Record<string, boolean>>(() => Object.fromEntries(FIELDS.map((f) => [f.id, isStored(f.id)])));
  const [check, setCheck] = useState<Check>(null);
  const done = () => onClose(isStored(TIKHUB_STORAGE));
  const test = async () => {
    setCheck('busy');
    setCheck(await fetch('/api/wings-shopping-v2/tikhub-check').then((x) => x.json()).catch(() => ({ ok: false, message: '확인하지 못했어요.' })));
  };
  const save = () => {
    for (const f of FIELDS) {
      const v = vals[f.id]?.trim();
      if (v) localStorage.setItem(f.id, v);
    }
    done();
  };
  const clear = (ids: string[]) => {
    ids.forEach((id) => localStorage.removeItem(id));
    setHad((h) => ({ ...h, ...Object.fromEntries(ids.map((id) => [id, false])) }));
    setCheck(null);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(isStored(TIKHUB_STORAGE));
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="API 설정">
      <button type="button" aria-label="닫기" onClick={done} className="absolute inset-0 bg-[#0d1a14]/40 backdrop-blur-sm" />
      <div className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-[0_40px_100px_-30px_rgba(0,0,0,.45)]">
        <p className="text-[11px] font-bold tracking-[0.22em] text-[var(--amber)]">API 설정</p>
        <h3 className="mt-1 text-xl font-extrabold tracking-tight text-text">내 API 키</h3>
        <p className="mt-1.5 text-sm text-muted">키는 이 브라우저에만 저장돼요. 저장된 키는 다시 보이지 않고, 바꿀 때만 새로 입력하면 돼요.</p>
        {GROUPS.map((g) => {
          const fields = FIELDS.filter((f) => f.group === g);
          const ok = fields.every((f) => had[f.id]);
          return (
            <section key={g} className="mt-5 rounded-2xl border border-line p-4">
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${ok ? 'bg-emerald-500' : 'bg-amber-400'}`} aria-hidden />
                <h4 className="text-sm font-extrabold text-text">{g}</h4>
                <span className="text-xs text-muted">{ok ? '저장됨' : '아직 없음'}</span>
                {fields[0].link && <a href={fields[0].link} target="_blank" rel="noreferrer" className="ml-auto text-xs font-semibold text-[var(--amber)] underline">키 발급받기</a>}
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{fields[0].help}</p>
              {fields.map((f) => (
                <div key={f.id} className="mt-3">
                  <label htmlFor={f.id} className="block text-xs font-bold text-text">{f.label}</label>
                  <input id={f.id} type="password" value={vals[f.id] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [f.id]: e.target.value }))} autoComplete="off" spellCheck={false}
                    placeholder={had[f.id] ? '저장돼 있어요 (바꿀 때만 입력)' : `${g} ${f.label}를 붙여 넣으세요`}
                    className="mt-1 w-full rounded-xl border border-line bg-[#fafaf7] px-3.5 py-2.5 text-sm text-text focus:border-[var(--amber)] focus:outline-none" />
                </div>
              ))}
              {g === 'TikHub' && check && (
                <p className={`mt-3 rounded-xl px-3.5 py-2.5 text-[13px] font-semibold ${check === 'busy' ? 'bg-stone-100 text-muted' : check.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-danger'}`} role="status">
                  {check === 'busy' ? 'TikHub에 확인하는 중…' : check.ok ? `${check.message}${check.balance != null ? ` 잔액 $${check.balance}` : ''}` : `${check.message.split(' (')[0]} TikHub 대시보드에서 새 키(만료일 넉넉히)를 만들어 다시 저장하세요.`}
                </p>
              )}
              {fields.some((f) => had[f.id]) && (
                <div className="mt-3 flex gap-2">
                  {g === 'TikHub' && <button type="button" onClick={test} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-text hover:bg-[#f6f5ef]">저장된 키 확인</button>}
                  <button type="button" onClick={() => clear(fields.map((f) => f.id))} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-danger hover:bg-red-50">지우기</button>
                </div>
              )}
            </section>
          );
        })}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={done} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-text hover:bg-[#f6f5ef]">닫기</button>
          <button type="button" onClick={save} disabled={!Object.values(vals).some((v) => v.trim())} className="rounded-xl bg-[#0d1a14] px-5 py-2.5 text-sm font-bold text-white hover:bg-black disabled:opacity-40">저장</button>
        </div>
      </div>
    </div>
  );
}
