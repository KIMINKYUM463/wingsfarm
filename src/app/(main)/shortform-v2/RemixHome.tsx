'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, frameUrl } from '@/lib/wings-shopping-v2/client';
import type { Project } from '@/lib/wings-shopping-v2/types';
import { ApiKeysModal, TIKHUB_STORAGE } from './ApiKeysModal';
import './remix-studio.css';

type Item = { id: string; name: string; createdAt: string; hasOutput: boolean; mode: string; lang?: string; cover?: string; coverUrl?: string; stage: 'new' | 'analysis' | 'clips' | 'script' | 'done' };

const STEPS = [
  { name: '상품 분석', sub: '산지·제철·셀링 포인트' },
  { name: '영상 수집', sub: '유튜브·틱톡·더우인·샤오홍슈' },
  { name: '장면 선별', sub: '글자 없는 신선한 장면만' },
  { name: '대본·음성', sub: '산지·당도·식감을 말로' },
  { name: '템플릿', sub: '44가지 화면 디자인' },
  { name: '자동 편집', sub: '자막·효과음까지 한 번에' },
];
const STAGE: Record<Item['stage'], string> = { new: '분석 중', analysis: '영상 찾는 중', clips: '대본 쓰기 전', script: '편집 중', done: '완성' };

const SUGGEST = ['딸기', '대게', '한라봉', '감귤', '완도 전복', '절임배추', '샤인머스캣', '고구마'];
/** 팝업(iframe)으로 열렸는지: 그러면 '메인으로' 대신 닫기 */
const inFrame = () => typeof window !== 'undefined' && window.self !== window.top;

/** 농수산물 AI 쇼핑숏폼 홈: 상품명 하나로 프로젝트 시작 + 샘플 영상 + 내가 만든 영상 */
export default function RemixHome() {
  const router = useRouter();
  const [item, setItem] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [framed, setFramed] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [muted, setMuted] = useState(true);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    setFramed(inFrame());
    setHasKey(!!localStorage.getItem(TIKHUB_STORAGE)?.trim());
    // 마케팅 화면에서 상품명을 정해 두고 열었으면 미리 채운다
    const q = new URLSearchParams(window.location.search).get('item');
    if (q) setItem(q.slice(0, 40));
    api<Item[]>('/api/wings-shopping-v2/projects')
      .then((list) => setItems(list.filter((p) => p.mode === 'remix')))
      .catch(() => setItems([]));
  }, []);
  const name = item.trim();
  const valid = name.length >= 1 && name.length <= 40 && !/^https?:\/\//.test(name);
  const close = () => (framed ? window.parent.postMessage('wingsfarm:close-shortform', window.location.origin) : router.push('/marketing'));
  const toggleSound = () => {
    const v = video.current;
    if (!v) return;
    v.muted = !v.muted;
    if (!v.muted) { v.currentTime = 0; void v.play(); }
    setMuted(v.muted);
  };

  const [deleting, setDeleting] = useState<string | null>(null);
  async function remove(p: Item) {
    if (!window.confirm(`'${p.name}' 숏폼을 지울까요?\n모은 영상·장면·음성까지 모두 지워지고 되돌릴 수 없어요.`)) return;
    setDeleting(p.id);
    try {
      await api(`/api/wings-shopping-v2/projects/${p.id}`, { method: 'DELETE' });
      setItems((list) => list?.filter((x) => x.id !== p.id) ?? null);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(null);
    }
  }

  async function start(e?: React.FormEvent, value = name) {
    e?.preventDefault();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const p = await api<Project>('/api/wings-shopping-v2/projects', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: value }),
      });
      router.push(`/shortform-v2/projects/${p.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <div className="light-keep wings-shopping-v2 remix-atelier harvest min-h-screen">

      <header className="mx-auto flex max-w-[1240px] items-center gap-4 border-b border-[var(--hair)] px-6 py-5 md:px-10">
        <span className="hv-serif text-[19px] font-bold tracking-[-0.02em] text-text">농수산물<span className="text-[var(--brass)]">AI</span> 쇼핑숏폼</span>
        <span className="hidden text-[11px] font-semibold tracking-[0.24em] text-muted sm:inline">WINGSFARM</span>
        <button type="button" onClick={() => setKeyOpen(true)}
          className="ml-auto flex items-center gap-2 text-[13px] font-semibold text-text underline-offset-4 hover:underline">
          <span className={`h-1.5 w-1.5 rounded-full ${hasKey ? 'bg-[var(--amber)]' : 'bg-[var(--brass)]'}`} aria-hidden />
          API 설정{!hasKey && <span className="text-muted"> · 키 필요</span>}
        </button>
        <button type="button" onClick={close}
          className="rounded-full border border-text px-4 py-1.5 text-[13px] font-semibold text-text transition hover:bg-text hover:text-white">
          {framed ? '닫기' : '메인으로'}
        </button>
      </header>

      {/* 첫 화면: 왼쪽 입력, 오른쪽 실제 샘플 영상 */}
      <section className="mx-auto grid max-w-[1240px] gap-14 px-6 pb-20 pt-14 md:px-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-20 lg:pt-20">
        <div className="flex flex-col">
          <p className="text-[12px] font-semibold tracking-[0.2em] text-[var(--brass)]">상품명 하나로 시작하는 숏폼</p>
          <h1 className="hv-serif mt-6 text-[clamp(2.4rem,5vw,4.25rem)] font-bold leading-[1.16] tracking-[-0.035em] text-text">
            이름만 적으면,<br />
            오늘 올릴 숏폼이<br />
            <em className="not-italic text-[var(--amber)]">완성돼요.</em>
          </h1>
          <p className="mt-7 max-w-[32rem] text-[16px] leading-[1.75] text-muted">
            AI가 네 곳의 플랫폼에서 같은 품목 영상을 모으고, 글자 없는 깨끗한 장면만 골라 산지·당도·식감을 살린 대본과 목소리, 자막·효과음까지 입혀요.
          </p>

          <form onSubmit={start} className="mt-12 max-w-[36rem]">
            <label htmlFor="rh-item" className="text-[13px] font-semibold text-text">어떤 상품을 홍보할까요?</label>
            <div className="mt-2 flex items-end gap-3 border-b-2 border-text pb-2 focus-within:border-[var(--amber)]">
              <input id="rh-item" value={item} onChange={(e) => setItem(e.target.value)} disabled={busy} autoComplete="off" spellCheck={false} autoFocus maxLength={40}
                placeholder="예: 완도 활전복"
                className="hv-serif min-w-0 flex-1 bg-transparent py-2 text-[clamp(1.5rem,2.6vw,2rem)] font-bold tracking-[-0.02em] text-text placeholder:font-medium placeholder:text-[#b9b4a6] focus:outline-none focus-visible:outline-none" />
              <button type="submit" disabled={!valid || busy}
                className="mb-1 shrink-0 rounded-full bg-text px-6 py-3 text-[15px] font-bold text-white transition hover:bg-[var(--amber)] disabled:bg-[#c9c5b8]">
                {busy ? '만드는 중…' : '프로젝트 만들기'}
              </button>
            </div>
            <p className="mt-4 text-[14px] leading-loose text-muted" aria-live="polite">
              {valid ? (
                <><b className="font-semibold text-text">{name}</b> 프로젝트를 만들고 영상을 찾아올게요.</>
              ) : (
                <>
                  <span className="mr-2 text-[12px] font-semibold tracking-[0.12em] text-[var(--brass)]">제철 추천</span>
                  {SUGGEST.map((x, i) => (
                    <span key={x}>
                      {i > 0 && <span className="mx-1.5 text-[#cfcabd]" aria-hidden>·</span>}
                      <button type="button" onClick={() => setItem(x)} className="font-medium text-text underline-offset-4 hover:text-[var(--amber)] hover:underline">{x}</button>
                    </span>
                  ))}
                </>
              )}
            </p>
            {error && <p className="mt-2 text-sm text-danger">{error}</p>}
          </form>

          <dl className="mt-auto grid max-w-[36rem] grid-cols-3 gap-6 border-t border-[var(--hair)] pt-6 max-lg:mt-14">
            {[['4곳', '영상 수집 플랫폼'], ['44종', '영상 템플릿'], ['0원', '글자 없는 장면은 지우기 비용 없음']].map(([v, l]) => (
              <div key={l}>
                <dd className="hv-serif text-[28px] font-bold tracking-[-0.03em] text-text">{v}</dd>
                <dt className="mt-1 text-[12px] leading-snug text-muted">{l}</dt>
              </div>
            ))}
          </dl>
        </div>

        {/* 샘플 영상 */}
        <figure className="relative mx-auto w-full max-w-[320px]">
          <div className="relative">
          {/* 휴대폰: 티타늄 테두리 + 다이내믹 아일랜드 + 옆 버튼 */}
          <div className="hv-phone relative rounded-[3rem] p-[10px]">
            <span aria-hidden className="absolute -left-[3px] top-[18%] h-10 w-[3px] rounded-l bg-[#2b2f2c]" />
            <span aria-hidden className="absolute -left-[3px] top-[28%] h-16 w-[3px] rounded-l bg-[#2b2f2c]" />
            <span aria-hidden className="absolute -right-[3px] top-[24%] h-20 w-[3px] rounded-r bg-[#2b2f2c]" />
            <div className="relative overflow-hidden rounded-[2.4rem] bg-black">
              <video ref={video} src="/remix-home/sample.mp4" poster="/remix-home/sample.jpg" autoPlay muted loop playsInline preload="metadata"
                aria-label="농수산물AI 쇼핑숏폼으로 만든 샘플 영상" className="block aspect-[9/19.5] w-full object-contain" />
              <span aria-hidden className="absolute left-1/2 top-2.5 h-[26px] w-[30%] -translate-x-1/2 rounded-full bg-black" />
              <button type="button" onClick={toggleSound}
                className="absolute bottom-5 right-4 rounded-full bg-black/55 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur transition hover:bg-black/75">
                {muted ? '소리 켜기' : '소리 끄기'}
              </button>
              <span aria-hidden className="absolute bottom-2 left-1/2 h-1 w-[34%] -translate-x-1/2 rounded-full bg-white/70" />
            </div>
          </div>
          </div>
          <figcaption className="relative mt-6 flex justify-center items-baseline gap-3 text-[13px] text-muted">
            <span className="text-[11px] font-bold tracking-[0.2em] text-[var(--brass)]">SAMPLE</span>
            <span>이 프로그램으로 만든 실제 영상 · 19초</span>
          </figcaption>
        </figure>
      </section>

      {/* 과정 */}
      <section className="border-y border-[var(--hair)] bg-[var(--paper-2)]">
        <ol className="mx-auto grid max-w-[1240px] grid-cols-2 px-6 sm:grid-cols-3 md:px-10 lg:grid-cols-6">
          {STEPS.map((s, i) => (
            <li key={s.name} className="border-[var(--hair)] py-7 pr-4 max-lg:border-b lg:border-l lg:pl-5 lg:first:border-l-0 lg:first:pl-0">
              <span className="hv-serif text-[13px] font-bold tabular-nums text-[var(--brass)]">{String(i + 1).padStart(2, '0')}</span>
              <p className="mt-2 text-[15px] font-bold text-text">{s.name}</p>
              <p className="mt-1 text-[13px] leading-snug text-muted">{s.sub}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 내 숏폼 */}
      <section className="mx-auto max-w-[1240px] px-6 pb-24 pt-16 md:px-10">
        <div className="flex items-baseline gap-3 border-b border-[var(--hair)] pb-4">
          <h2 className="hv-serif text-[26px] font-bold tracking-[-0.03em] text-text">내 농수산물 숏폼</h2>
          {items && <span className="text-sm tabular-nums text-muted">{items.length}편</span>}
        </div>
        {items === null ? (
          <ul className="mt-8 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {[...Array(6)].map((_, i) => <li key={i} className="aspect-[9/16] animate-pulse rounded-[4px] bg-[#e6e1d4]" />)}
          </ul>
        ) : items.length === 0 ? (
          <p className="mt-8 text-[15px] text-muted">아직 만든 영상이 없어요. 위에 상품명을 넣어 첫 숏폼을 만들어 보세요.</p>
        ) : (
          <ul className="mt-8 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {items.map((p) => (
              <li key={p.id} className="group relative">
                <button type="button" onClick={() => remove(p)} disabled={deleting === p.id} aria-label={`${p.name} 지우기`}
                  className="absolute right-2 top-2 z-10 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white opacity-0 backdrop-blur transition hover:bg-danger focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-100">
                  {deleting === p.id ? '지우는 중…' : '지우기'}
                </button>
                <Link href={`/shortform-v2/projects/${p.id}`} className="block">
                  <div className="relative aspect-[9/16] overflow-hidden rounded-[4px] bg-[var(--forest)]">
                    {p.coverUrl || p.cover ? <img src={p.coverUrl ?? frameUrl(p.id, p.cover!)} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.03]" />
                      : <div className="grid h-full w-full place-items-center hv-serif text-3xl font-bold text-white/25">{p.name.slice(0, 1)}</div>}
                  </div>
                  <p className="mt-3 line-clamp-1 text-[14px] font-semibold text-text group-hover:text-[var(--amber)]">{p.name}</p>
                  <p className="mt-0.5 text-[12px] tabular-nums text-muted">
                    <span className={p.stage === 'done' ? 'font-semibold text-[var(--amber)]' : ''}>{STAGE[p.stage]}</span> · {new Date(p.createdAt).toLocaleDateString('ko-KR')}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {keyOpen && <ApiKeysModal onClose={(saved) => { setKeyOpen(false); setHasKey(saved); }} />}
    </div>
  );
}
