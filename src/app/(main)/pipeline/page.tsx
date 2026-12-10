"use client";

import { AutomationCenter } from "./Automation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppLink } from "@/components/AppLink";
import { SEASON_ITEMS } from "@/lib/data/season";
import { CS_TAIL, products as B2B } from "@/lib/b2b/products";
import { imageUrl } from "@/lib/b2b/utils";
import { originOf, parseOrigin, searchKeywords } from "@/lib/b2b/origin";
import type { Product } from "@/lib/b2b/types";
import { AiOrb, AiRun, Bar, CountTo, Glass, KEYFRAMES, Ring, Typewriter } from "./ai";
import { Sparkline } from "@/components/charts";
import { KeywordDetail } from "@/components/KeywordDetail";
import { useKeywordReport, volumeText } from "@/components/keyword/shared";
import { DEFAULT_HOLIDAYS } from "@/lib/data/holidays";
import { upcomingMajorHolidays } from "@/lib/holidays";
import { changeRate, splitItemName, type KamisPrice, type KamisResponse } from "@/lib/kamis";
import { growthText } from "@/lib/format";
import { itemOf } from "@/lib/agri";
import { marketQuery, similarWeight, weightKg } from "@/lib/market";
import { PREP_LEAD_DAYS } from "@/lib/season";
import { currentTrend, marketSeries, seasonOnlyTrends, sourcingOutlook, sourcingVerdict, type SourcingOutlook, type SourcingVerdict, type TrendItem, type TrendsResponse, type VerdictTone } from "@/lib/trends";

/**
 * 윙스팜AI 자동화: 소싱 → B2B 선택 → 상세페이지 → 쿠팡 등록 → 주문 처리 → CS. AI가 각 단계를 처리하는 모습을 보여 준다.
 * shortcut: 1단계는 실데이터(네이버·KAMIS·B2B). 4~6단계는 쿠팡·B2B에 쓰지 않는다(6단계 AI 답변만 실제 AI).
 *           실제 연결은 B2B 서버(supabase/b2b.sql)·쿠팡 상품 등록 API·예약 작업이 생기면 단계별로 바꾼다.
 */
const STEPS = [
  { t: "상품 소싱", s: "윙스팜 B2B 전체 상품을 카테고리별로 AI가 점수로 골라요", k: "Sourcing" },
  { t: "B2B 상품 선택", s: "공급가로 마진을 계산해요", k: "Supply" },
  { t: "상세페이지 생성", s: "AI가 문구와 구성을 써요", k: "Content" },
  { t: "쿠팡 자동 등록", s: "상품 정보가 자동으로 채워져요", k: "Listing" },
  { t: "주문 자동 처리", s: "발주부터 송장까지 알아서", k: "Fulfillment" },
  { t: "CS 자동 응대", s: "고객 문의에 AI가 답해요", k: "Support" },
] as const;

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const minPrice = (p: Product) => Math.min(...p.options.map((o) => o.price));
const shipCost = (p: Product) => (p.shipping === "무료" ? 0 : 3500);
/** 셀러 마진 25% 가 남는 쿠팡 판매가 (B2B 공급가 재책정과 같은 규칙, scripts/reprice-b2b.ts) */
const SELLER_MARGIN = 0.25;
const targetSell = (cost: number, ship: number) => Math.ceil((cost + ship) / (1 - 0.108 - SELLER_MARGIN) / 100) * 100 - 10;
const sellPrice = (p: Product) => targetSell(minPrice(p), shipCost(p));
const FEE = 0.108;
const marginOf = (p: Product) => {
  const sell = sellPrice(p);
  return sell - minPrice(p) - shipCost(p) - Math.round(sell * FEE);
};
const cleanName = (p: Product) => p.name.replace(/\[[^\]]*\]|\([^)]*\)|[★☆]/g, "").replace(/\s+/g, " ").trim();
const b2bFor = (item: string) => {
  const re = item.length === 1 ? new RegExp(`(^|[^가-힣])${item}([^가-힣]|$)`) : null;
  return B2B.filter((p) => !p.soldOut && (re ? re.test(p.name) : p.name.includes(item) || cleanName(p).includes(item)));
};
const COUPANG_CATEGORY: Record<string, string> = {
  "과일🍎": "식품 › 신선식품 › 과일류", "농산🥦": "식품 › 신선식품 › 채소류", "🐟수산🐙": "식품 › 신선식품 › 수산물",
  "🦑건어물 🦑": "식품 › 신선식품 › 건어물", "축산🥩": "식품 › 신선식품 › 축산물", "🌶️김치🥬": "식품 › 반찬/간편식 › 김치",
};

function Workspace({ project, onSave, onBack }: { project: AutoProject; onSave: (p: AutoProject) => void; onBack: () => void }) {
  const month = new Date().getMonth() + 1;
  const [step, setStep] = useState(project.step);
  const [maxStep, setMaxStep] = useState(project.maxStep);
  const [item, setItem] = useState<string | null>(project.item);
  const [product, setProduct] = useState<Product | null>(() => B2B.find((p) => p.id === project.productId) ?? null);
  const [auto, setAuto] = useState(false);
  const [finished, setFinished] = useState(project.finished);
  const [run, setRun] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(project.detailId);
  // 진행 상황을 프로젝트에 바로바로 저장 (뒤로 갔다 와도 이어서)
  const save = useRef(onSave);
  save.current = onSave;
  // 상세페이지 id 는 화면이 이미 닫혔어도(목록으로 나감) 이 프로젝트에 남긴다
  const saveDetail = useRef((id: string) => {
    const cur = loadAll().find((x) => x.id === project.id);
    if (cur) save.current({ ...cur, detailId: id });
  });
  useEffect(() => {
    save.current({
      ...project,
      name: product ? cleanName(product) : item ? `${item} 자동화` : project.name,
      step, maxStep, item, productId: product?.id ?? null, detailId, finished,
      image: product?.image ?? project.image, updatedAt: new Date().toISOString(),
    });
  }, [step, maxStep, item, product, detailId, finished]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (i: number) => { setStep(i); setMaxStep((m) => Math.max(m, i)); };
  const [ops, setOps] = useState(false);

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#f5f6f1] text-stone-900">
      <style>{KEYFRAMES}</style>
      {ops && <AutomationCenter product={product?.name ?? item ?? "윙스팜 상품"} onClose={() => setOps(false)} />}
      {/* 배경 빛 */}
      <div aria-hidden className="pointer-events-none absolute -left-40 -top-40 size-[38rem] rounded-full bg-emerald-300/30 blur-[120px]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-52 right-[-10rem] size-[42rem] rounded-full bg-amber-200/30 blur-[140px]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(20,50,35,.045)_1px,transparent_1px),linear-gradient(90deg,rgba(20,50,35,.045)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />

      {/* 위 막대 */}
      <header className="relative z-10 flex h-16 shrink-0 items-center gap-4 border-b border-stone-200 px-5 md:px-8">
        <div className="flex items-center gap-3">
          <AiOrb busy={auto} />
          <div className="leading-tight">
            <p className="text-[15px] font-extrabold tracking-tight">윙스팜AI 자동화</p>
            <p className="text-[11px] font-medium text-stone-500">소싱부터 CS까지, AI가 처리해요</p>
          </div>
        </div>
        <div className="mx-auto hidden w-full max-w-lg items-center gap-1.5 md:flex">
          {STEPS.map((s, i) => (
            <span key={s.k} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${i < step || finished ? "bg-emerald-400" : i === step ? "bg-gradient-to-r from-emerald-400 to-amber-200" : "bg-stone-200"}`} />
          ))}
        </div>
        <button type="button" onClick={onBack} className="ml-auto rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100 md:ml-0">← 프로젝트 목록</button>
      </header>

      <div className="relative z-10 flex min-h-0 flex-1">
        {/* 왼쪽 단계 */}
        <aside className="hidden w-[18.5rem] shrink-0 flex-col border-r border-stone-200 px-4 py-6 md:flex">
          <button type="button" onClick={() => setOps(true)}
            className="wf-anim relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-400 to-emerald-600 px-4 py-3.5 text-left text-[#03140c]"
            style={{ animation: "wf-glow 2.6s ease-in-out infinite" }}>
            <span className="block text-sm font-extrabold">⚡ 주문 자동 처리 · CS 자동 응대</span>
            <span className="mt-0.5 block text-[11px] font-semibold text-emerald-950/70">새 주문과 문의를 실시간으로 처리해요</span>
          </button>

          <p className="mt-7 px-2 text-[10px] font-bold uppercase tracking-[0.22em] text-stone-400">Workflow</p>
          <ol className="relative mt-3 space-y-1">
            <span aria-hidden className="absolute bottom-7 left-[25px] top-7 w-px bg-gradient-to-b from-emerald-400/40 via-stone-200 to-stone-100" />
            {STEPS.map((s, i) => {
              const on = i === step && !finished;
              const can = i <= maxStep;
              const done = i < step || finished;
              return (
                <li key={s.k}>
                  <button type="button" disabled={!can || auto} onClick={() => setStep(i)}
                    className={`relative flex w-full items-start gap-3 rounded-2xl px-2 py-2.5 text-left transition ${on ? "bg-white shadow-sm ring-1 ring-emerald-400/30" : can ? "hover:bg-white/70" : ""}`}>
                    <span className={`relative z-10 grid size-[34px] shrink-0 place-items-center rounded-full text-xs font-bold ${on ? "bg-emerald-600 text-white shadow-[0_0_24px_-2px_rgba(52,211,153,.8)]" : done ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-400/40" : "bg-stone-100 text-stone-400 ring-1 ring-stone-200"}`}>
                      {done ? "✓" : i + 1}
                    </span>
                    <span className="min-w-0 pt-0.5">
                      <span className={`block text-[10px] font-bold uppercase tracking-[0.16em] ${on ? "text-emerald-700" : "text-stone-400"}`}>{s.k}</span>
                      <span className={`block text-sm font-bold ${on ? "text-stone-900" : can ? "text-stone-800" : "text-stone-400"}`}>{s.t}</span>
                      <span className={`block text-[11px] ${can ? "text-stone-500" : "text-stone-300"}`}>{s.s}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          <Glass className="mt-auto p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">Now</p>
            <p className="mt-1.5 text-sm font-semibold text-stone-900">{product ? cleanName(product) : item ? `${item} 소싱 중` : "아직 고른 상품이 없어요"}</p>
            <p className="mt-0.5 text-[11px] text-stone-500">{product ? `공급가 ${won(minPrice(product))} · 판매가 ${won(sellPrice(product))}` : `${month}월 제철 품목 분석`}</p>
          </Glass>
          <AppLink href="/marketing" className="mt-2.5 rounded-2xl border border-dashed border-stone-200 px-4 py-3 text-xs text-stone-500 hover:border-emerald-400/40 hover:text-stone-900">
            <b className="text-stone-800">번외 · 마케팅</b> 숏폼·쓰레드·블로그는 마케팅에서 →
          </AppLink>
        </aside>

        {/* 본문 */}
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-5xl px-5 py-9 md:px-10">
            <div key={`h${step}`} className="wf-up">
              <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-emerald-700">Step {step + 1} · {STEPS[step].k}</p>
              <h1 className="mt-2 bg-gradient-to-r from-stone-900 via-stone-900 to-emerald-700 bg-clip-text text-4xl font-extrabold tracking-[-0.035em] text-transparent md:text-5xl">{STEPS[step].t}</h1>
              <p className="mt-2 text-[15px] text-stone-600">{STEPS[step].s}</p>
            </div>

            <div className="mt-8">
              {step === 0 && <Sourcing key={`s${run}`} auto={auto} onPick={(it) => { setItem(it); setProduct(null); go(1); }} onPickProduct={(p, it) => { setItem(it); setProduct(p); setDetailId(null); go(2); }} />}
              {step === 1 && item && <Supply key={`${item}${run}`} item={item} auto={auto} onPick={(p) => { setProduct(p); setDetailId(null); go(2); }} />}
              {step === 2 && product && <Content key={`${product.id}${run}`} product={product} item={item!} auto={auto} projectId={detailId} onProject={(id) => { setDetailId(id); saveDetail.current(id); }} onDone={() => go(3)} />}
              {step === 3 && product && <Listing key={`${product.id}${run}`} product={product} item={item!} auto={auto} detailId={detailId} onDone={() => go(4)} />}
              {step === 4 && product && <Fulfill key={`${product.id}${run}`} product={product} auto={auto} onDone={() => go(5)} />}
              {step === 5 && product && <Support key={`${product.id}${run}`} product={product} onDone={() => { setFinished(true); setAuto(false); }} />}
            </div>

            {finished && step === 5 && (
              <Glass className="wf-up mt-6 flex flex-wrap items-center gap-4 border-emerald-400/30 bg-emerald-50 p-6">
                <AiOrb size={44} />
                <div className="mr-auto">
                  <p className="text-lg font-extrabold">6단계 자동화가 끝났어요</p>
                  <p className="text-sm text-stone-600">{product && cleanName(product)} · 소싱 → 등록 → 주문 3건 처리 → 문의 3건 응대</p>
                </div>
                <button type="button" onClick={() => setOps(true)} className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-stone-800">주문·CS 실시간 자동화 켜기</button>
              </Glass>
            )}

            {!auto && (
              <div className="mt-10 flex items-center justify-between border-t border-stone-200 pt-5">
                <button type="button" onClick={() => setStep((x) => Math.max(0, x - 1))} disabled={step === 0} className="rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-25">← 이전 단계</button>
                <button type="button" onClick={() => setStep((x) => Math.min(maxStep, x + 1))} disabled={step >= maxStep} className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-stone-800 disabled:opacity-25">다음 단계 →</button>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

/* ───────── 1. 소싱 ───────── */
/**
 * 윙스팜AI 대시보드와 같은 실데이터로 고른다: 네이버 데이터랩 주간 관심도(/api/trends) → 최근 증감·작년 대비·작년 이후 흐름·소싱 판단,
 * 네이버 검색광고 월간 검색수·광고 경쟁(/api/keyword), KAMIS 도매 시세(/api/prices), 윙스팜 B2B 공급가 마진, 다가오는 명절.
 */
type SourceRow = {
  t: TrendItem;
  supply: Product[];
  current: ReturnType<typeof currentTrend>;
  outlook: SourcingOutlook | null;
  verdict: SourcingVerdict;
  price: KamisPrice | null;
  marginPct: number;
  demand: number;
  score: number;
};
const VERDICT_STYLE: Record<VerdictTone, string> = {
  go: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  test: "bg-amber-50 text-amber-700 ring-amber-200",
  hold: "bg-stone-100 text-stone-600 ring-stone-200",
  clear: "bg-rose-50 text-rose-600 ring-rose-200",
  unknown: "bg-stone-100 text-stone-500 ring-stone-200",
};
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const kamisFor = (name: string, prices: KamisPrice[]) => {
  const hits = prices.filter((p) => splitItemName(p.name, p.unit).main === name && p.today);
  return hits.find((p) => p.cls === "도매") ?? hits[0] ?? null;
};

const CATS = ["전체", "과일", "농산", "수산", "건어물", "축산", "김치", "가공식품", "선물세트"] as const;
type Cat = (typeof CATS)[number];
const catOf = (p: Product) => p.category.replace(/[^가-힣]/g, "") as Cat;
const seasonCat = (t: TrendItem): Cat => (t.category === "채소" ? "농산" : t.category === "가공" ? "가공식품" : (t.category as Cat));
const B2B_OPTIONS = B2B.reduce((n, p) => n + p.options.length, 0);
const B2B_ITEMS = new Set(B2B.map((p) => itemOf(p.name) ?? cleanName(p))).size;
const marginPctOf = (p: Product) => Math.max(0, Math.round((marginOf(p) / sellPrice(p)) * 100));

function Sourcing({ auto, onPick, onPickProduct }: { auto: boolean; onPick: (item: string) => void; onPickProduct: (p: Product, item: string) => void }) {
  const today = useMemo(() => new Date(), []);
  const [cat, setCat] = useState<Cat>("전체");
  const [trends, setTrends] = useState<TrendsResponse | null>(null);
  const [prices, setPrices] = useState<KamisPrice[] | null>(null);
  const [animDone, setAnimDone] = useState(false);
  const [detail, setDetail] = useState<TrendItem | null>(null);
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/trends").then((r) => r.json()).then(setTrends).catch(() => setTrends({ source: "season", updatedAt: "", periods: [], items: seasonOnlyTrends(today), warning: "검색 추이를 불러오지 못했어요." }));
    fetch("/api/prices").then((r) => r.json()).then((j: KamisResponse) => setPrices(j.items ?? [])).catch(() => setPrices([]));
  }, [today]);
  const ready = animDone && !!trends && !!prices;
  const live = trends?.source === "naver";
  const market = useMemo(() => marketSeries(trends?.items ?? []), [trends]);

  const rows = useMemo<SourceRow[]>(() => {
    if (!trends || !prices) return [];
    // 제철·출하 임박 품목 + 제철이 아니어도 B2B 에 상품이 있는 품목은 모두 분석
    const pool = trends.items.filter((t) => t.inSeason || t.daysUntilStart <= PREP_LEAD_DAYS || b2bFor(t.name).length > 0);
    const base = pool.map((t) => {
      const supply = b2bFor(t.name);
      const best = [...supply].sort((a, b) => marginOf(b) - marginOf(a))[0];
      const outlook = live ? sourcingOutlook(t, market, trends.periods, today, 8) : null;
      return {
        t, supply, outlook,
        current: currentTrend(t),
        verdict: sourcingVerdict(outlook),
        price: kamisFor(t.name, prices),
        marginPct: best ? Math.max(0, Math.round((marginOf(best) / sellPrice(best)) * 100)) : 0,
      };
    });
    const top = Math.max(1, ...base.map((r) => r.current.score));
    return base
      .map((r) => {
        const demand = live ? clamp((r.current.score / top) * 100) : 0;
        const momentum = r.outlook ? clamp(50 + r.outlook.rise * 100) : 50;
        const yoy = r.outlook ? clamp(50 + r.outlook.yoy * 100) : 50;
        const margin = Math.min(100, r.marginPct * 4);
        const raw = !r.supply.length ? 0 : live ? demand * 0.35 + momentum * 0.25 + yoy * 0.1 + margin * 0.3 : margin * 0.6 + (r.t.inSeason ? 40 : 25);
        // 작년 흐름상 검색이 꺾이는 품목은 지금 새로 소싱할 이유가 약하다
        const score = clamp(raw * (r.verdict.tone === "clear" ? 0.65 : r.verdict.tone === "test" ? 0.9 : 1));
        return { ...r, demand, score };
      })
      .sort((a, b) => b.score - a.score);
  }, [trends, prices, live, market, today]);

  const holiday = useMemo(() => upcomingMajorHolidays(DEFAULT_HOLIDAYS, today, 1)[0], [today]);
  const dday = holiday ? Math.ceil((holiday.first.getTime() - today.getTime()) / 86400000) : null;
  const best = rows[0];
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    if (!ready || !auto || !best) return;
    const t = setTimeout(() => pick.current(best.t.name), 1800);
    return () => clearTimeout(t);
  }, [ready, auto, best]);

  const summary = best && best.supply.length
    ? `${best.t.name}을(를) 1순위로 골랐어요. ${live ? `최근 2주 검색 ${growthText(best.current.growth)}, ` : ""}${best.outlook ? `작년 이 시기 이후 8주간 검색 ${growthText(best.outlook.rise)}, 올해는 작년보다 ${growthText(best.outlook.yoy)}. ` : ""}${best.price ? `도매 시세 ${won(best.price.today!)}(${best.price.unit})${changeRate(best.price.today, best.price.monthAgo) !== null ? `, 한 달 새 ${growthText(changeRate(best.price.today, best.price.monthAgo)!)}` : ""}. ` : ""}윙스팜 B2B 공급가로 마진율 ${best.marginPct}% — ${best.verdict.title}.`
    : "";

  return (
    <div className="space-y-5">
      <AiRun title={`윙스팜 B2B 상품 ${B2B.length}개 · 품목 ${B2B_ITEMS}종 실데이터 분석`} onDone={() => setAnimDone(true)}
        lines={["제철 출하 캘린더에서 이번 달·다음 달 품목 불러오기", "네이버 데이터랩 1년치 주간 검색 관심도 조회", "작년 같은 시기 이후 8주 흐름으로 수요 예측", "KAMIS 도매 시세·한 달 변동 대조", "윙스팜 B2B 공급가로 쿠팡 마진 계산", "종합 점수로 순위 매기기"]} />

      <CatalogScan />

      {animDone && !ready && <Glass className="p-5 text-sm text-stone-500">데이터를 마저 불러오는 중이에요…</Glass>}

      {ready && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <Glass className="wf-up p-4">
              <p className="text-[11px] font-semibold text-stone-500">데이터 출처</p>
              <p className="mt-1 text-sm font-bold text-stone-900">{live ? "네이버 데이터랩 · 검색광고 실시간" : "제철 정보만 (네이버 키 필요)"}</p>
              <p className="mt-0.5 text-[11px] text-stone-400">KAMIS 시세 {prices!.length ? `${prices!.length}개 품목` : "연결 안 됨"} · B2B 상품 {B2B.length}개</p>
            </Glass>
            <Glass className="wf-up p-4" style={{ animationDelay: "80ms" }}>
              <p className="text-[11px] font-semibold text-stone-500">분석 규모</p>
              <p className="mt-1 text-sm font-bold text-stone-900">B2B 상품 {B2B.length}개 · 옵션 {B2B_OPTIONS}개 · 품목 {B2B_ITEMS}종</p>
              <p className="mt-0.5 text-[11px] text-stone-400">네이버 검색 흐름 분석 {rows.length}개 품목 · {CATS.length - 1}개 카테고리</p>
            </Glass>
            <Glass className="wf-up p-4" style={{ animationDelay: "160ms" }}>
              <p className="text-[11px] font-semibold text-stone-500">다가오는 명절</p>
              <p className="mt-1 text-sm font-bold text-stone-900">{holiday ? `${holiday.name} D-${dday}` : "–"}</p>
              <p className="mt-0.5 text-[11px] text-stone-400">{holiday ? "선물세트 상세페이지는 3~4주 전에 준비" : ""}</p>
            </Glass>
          </div>

          {trends!.warning && <p className="rounded-2xl bg-amber-50 px-4 py-3 text-xs text-amber-800">{trends!.warning}</p>}

          {summary && (
            <Glass className="wf-up flex gap-3 border-emerald-200 bg-emerald-50/60 p-5">
              <AiOrb size={32} />
              <p className="text-sm leading-relaxed text-stone-800"><Typewriter text={summary} /></p>
            </Glass>
          )}

          <div className="sticky top-0 z-10 -mx-1 flex gap-1.5 overflow-x-auto bg-gradient-to-b from-[#f7f8f5] via-[#f7f8f5] to-transparent px-1 pb-3 pt-1" role="tablist" aria-label="카테고리">
            {CATS.map((c) => {
              const n = c === "전체" ? B2B.length : B2B.filter((p) => catOf(p) === c).length;
              return (
                <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
                  className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold transition ${cat === c ? "bg-stone-900 text-white shadow-md" : "border border-stone-200 bg-white text-stone-600 hover:border-emerald-300 hover:text-stone-900"}`}>
                  {c}<span className={`ml-1.5 text-[11px] font-semibold ${cat === c ? "text-emerald-300" : "text-stone-400"}`}>{n}</span>
                </button>
              );
            })}
          </div>

          {(() => {
            const shown = rows.filter((r) => cat === "전체" || seasonCat(r.t) === cat);
            return shown.length ? (
              <>
                <h3 className="text-sm font-bold text-stone-900">제철 품목 AI 분석 <span className="font-medium text-stone-400">· {cat} {shown.length}개 · 네이버 검색 흐름 기반</span></h3>
                <div className="grid gap-3 xl:grid-cols-2">
                  {shown.map((r, i) => <SourceCard key={r.t.name} r={r} rank={i} live={live} auto={auto} onPick={() => onPick(r.t.name)} onDetail={() => setDetail(r.t)} />)}
                </div>
              </>
            ) : <Glass className="p-5 text-sm text-stone-500">{cat}은(는) 지금 제철 분석 대상이 없어요. 아래 B2B 상품 랭킹에서 골라 주세요.</Glass>;
          })()}

          <ProductRanking cat={cat} rows={rows} auto={auto} onPick={onPickProduct} />
          <p className="text-[11px] text-stone-400">점수 = 검색 관심도 35% + 작년 흐름 25% + 올해/작년 10% + B2B 마진 30%. 카드의 ‘분석 보기’는 윙스팜AI 대시보드와 같은 품목 분석(AI 분석 포함)이에요.</p>
        </>
      )}
      {detail && trends && <KeywordDetail item={detail} items={trends.items} market={market} periods={trends.periods} today={today} onClose={() => setDetail(null)} onOpen={setFrame} />}
      {frame && <PagePopup href={frame} onClose={() => setFrame(null)} />}
    </div>
  );
}

function SourceCard({ r, rank, live, auto, onPick, onDetail }: { r: SourceRow; rank: number; live: boolean; auto: boolean; onPick: () => void; onDetail: () => void }) {
  const has = r.supply.length > 0;
  const meta = SEASON_ITEMS.find((s) => s.name === r.t.name);
  const { data: kw, loading } = useKeywordReport(has ? meta?.searchKeyword ?? r.t.name : "");
  const priceMove = r.price ? changeRate(r.price.today, r.price.monthAgo) : null;
  const tone = (n: number | null | undefined) => (n == null ? "text-stone-400" : n >= 0 ? "text-emerald-600" : "text-rose-500");
  return (
    <div style={{ animationDelay: `${rank * 70}ms` }}
      className={`wf-up relative overflow-hidden rounded-3xl border p-5 transition ${has ? "border-stone-200/80 bg-white hover:border-emerald-400/40 hover:shadow-[0_20px_40px_-28px_rgba(6,95,70,.45)]" : "border-stone-200/60 bg-white/60 opacity-50"}`}>
      <div className="flex items-center gap-4">
        <Ring value={r.score} label="점수" />
        <div className="min-w-0 flex-1">
          {rank < 3 && has && <span className="mb-1 inline-block rounded-full bg-gradient-to-r from-amber-200 to-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-amber-950">AI 추천 {rank + 1}위</span>}
          <p className="whitespace-nowrap text-xl font-extrabold tracking-tight">{r.t.name}</p>
          <p className="text-xs text-stone-500">{r.t.category} · {r.t.inSeason ? "지금 제철" : `시즌 D-${r.t.daysUntilStart}`} · {has ? `B2B 공급 ${r.supply.length}개` : "B2B 공급 없음"}</p>
        </div>
        {live && r.current.recent.length > 1 && <span className="hidden shrink-0 sm:block" title="최근 12주 검색 관심도"><Sparkline values={r.current.recent} width={80} height={28} /></span>}
      </div>

      <span className={`mt-4 inline-block rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${VERDICT_STYLE[r.verdict.tone]}`}>{r.verdict.title}</span>
      {has && <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{r.verdict.message}</p>}

      {has && (
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Metric label="월간 검색수">{loading ? "…" : kw?.volume ? volumeText(kw.volume.total) : "–"}</Metric>
          <Metric label="광고 경쟁">{loading ? "…" : kw?.volume?.adCompetition ?? "–"}</Metric>
          <Metric label="최근 2주">{live ? <span className={tone(r.current.growth)}>{growthText(r.current.growth)}</span> : "–"}</Metric>
          <Metric label="올해 vs 작년">{r.outlook ? <span className={tone(r.outlook.yoy)}>{growthText(r.outlook.yoy)}</span> : "–"}</Metric>
          <Metric label="도매 시세">{r.price ? <>{won(r.price.today!)}{priceMove !== null && <span className={`ml-1 text-[10px] ${tone(-priceMove)}`}>{growthText(priceMove)}</span>}</> : "–"}</Metric>
          <Metric label="B2B 마진율"><span className="text-emerald-700">{r.marginPct}%</span></Metric>
        </dl>
      )}
      {has && live && <div className="mt-3"><Bar label="검색 관심도 (분석 품목 중 상대값)" value={r.demand} /></div>}
      <p className="mt-3 text-xs leading-relaxed text-stone-500">{r.t.tip}</p>

      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onDetail} className="flex-1 rounded-xl border border-stone-200 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50">분석 보기</button>
        <button type="button" disabled={!has || auto} onClick={onPick} className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-40">이 품목 선택</button>
      </div>
    </div>
  );
}

/** 윙스팜AI 다른 화면(키워드 정밀 분석·마진 계산)을 자동화 화면을 떠나지 않고 큰 팝업으로 */
function PagePopup({ href, onClose }: { href: string; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const title = href.startsWith("/margin") ? "마진 계산" : `키워드 정밀 분석 · ${new URLSearchParams(href.split("?")[1]).get("q") ?? ""}`;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 md:p-8" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="닫기" onClick={onClose} className="absolute inset-0 bg-stone-900/50 backdrop-blur-sm" />
      <div className="wf-up relative flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-white shadow-[0_40px_100px_-30px_rgba(0,0,0,.5)]">
        <div className="flex shrink-0 items-center gap-3 border-b border-stone-200 px-5 py-3">
          <AiOrb size={26} />
          <p className="mr-auto text-sm font-extrabold text-stone-900">{title}</p>
          <button type="button" onClick={onClose} className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-bold text-white hover:bg-stone-800">닫고 돌아가기</button>
        </div>
        <iframe src={href} title={title} className="min-h-0 w-full flex-1 bg-stone-50" />
      </div>
    </div>
  );
}

/** B2B 카탈로그 전체를 AI가 훑는 화면: 상품 사진이 차례로 켜지고 카테고리별 개수가 올라간다 */
function CatalogScan() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((x) => { if (x >= B2B.length) { clearInterval(t); return x; } return Math.min(B2B.length, x + 4); }), 40);
    return () => clearInterval(t);
  }, []);
  const done = n >= B2B.length;
  const counts = CATS.slice(1).map((c) => [c, B2B.slice(0, n).filter((p) => catOf(p) === c).length] as const);
  return (
    <Glass className="overflow-hidden p-5">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div>
          <p className="text-[11px] font-bold tracking-[0.18em] text-emerald-700">WINGSFARM B2B CATALOG</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-stone-900">{n.toLocaleString("ko-KR")}<span className="text-base font-bold text-stone-400"> / {B2B.length}개 상품 {done ? "스캔 완료" : "스캔 중"}</span></p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {counts.map(([c, k]) => <span key={c} className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-semibold text-stone-600">{c} <span className="tabular-nums text-emerald-700">{k}</span></span>)}
        </div>
      </div>
      <div className="relative mt-4 grid grid-cols-[repeat(auto-fill,minmax(34px,1fr))] gap-1">
        {B2B.map((p, i) => (
          <img key={p.id} src={imageUrl(p.image)} alt="" loading="lazy" title={cleanName(p)}
            className={`aspect-square w-full rounded-md object-cover transition duration-500 ${i < n ? "opacity-100" : "opacity-10 grayscale"} ${i >= n - 4 && !done ? "ring-2 ring-emerald-400" : ""}`} />
        ))}
        {!done && <span className="wf-anim pointer-events-none absolute inset-y-0 w-1/4 bg-gradient-to-r from-transparent via-emerald-200/40 to-transparent" style={{ animation: "wf-scan 1.4s linear infinite" }} />}
      </div>
    </Glass>
  );
}

/** 카테고리 안의 B2B 상품 전체 랭킹 (마진율 + 제철 품목이면 검색 흐름 가산) */
function ProductRanking({ cat, rows, auto, onPick }: { cat: Cat; rows: SourceRow[]; auto: boolean; onPick: (p: Product, item: string) => void }) {
  const [limit, setLimit] = useState(20);
  const [q, setQ] = useState("");
  useEffect(() => setLimit(20), [cat]);
  const list = useMemo(() => {
    const byItem = new Map(rows.map((r) => [r.t.name, r]));
    return B2B.filter((p) => !p.soldOut && (cat === "전체" || catOf(p) === cat) && (!q || p.name.includes(q)))
      .map((p) => {
        const item = itemOf(p.name) ?? cleanName(p);
        const r = byItem.get(item);
        const m = marginPctOf(p);
        return { p, item, r, m, score: clamp(Math.min(100, m * 4) * 0.6 + (r ? r.score * 0.4 : 20)) };
      })
      .sort((a, b) => b.score - a.score);
  }, [cat, rows, q]);
  const tone = (n: number) => (n >= 0 ? "text-emerald-600" : "text-rose-500");
  return (
    <Glass className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-stone-200 p-5">
        <div className="mr-auto">
          <h3 className="text-base font-extrabold text-stone-900">윙스팜 B2B 상품 랭킹 · {cat}</h3>
          <p className="text-xs text-stone-500">판매 가능 {list.length}개 · 공급가 기준 쿠팡 마진과 검색 흐름으로 정렬</p>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="상품명 검색" aria-label="상품명 검색"
          className="w-48 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-[11px] text-stone-500">
            <tr><th className="px-4 py-2 text-left font-semibold">#</th><th className="px-2 py-2 text-left font-semibold">상품</th><th className="px-2 py-2 text-right font-semibold">공급가</th><th className="px-2 py-2 text-right font-semibold">추천 판매가</th><th className="px-2 py-2 text-right font-semibold">마진율</th><th className="px-2 py-2 text-center font-semibold">검색 흐름</th><th className="px-2 py-2 text-center font-semibold">점수</th><th className="px-4 py-2" /></tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map(({ p, item, r, m, score }, i) => (
              <tr key={p.id} className="border-t border-stone-100 hover:bg-emerald-50/40">
                <td className="px-4 py-2.5 text-xs font-bold tabular-nums text-stone-400">{i + 1}</td>
                <td className="px-2 py-2.5">
                  <div className="flex items-center gap-3">
                    <img src={imageUrl(p.image)} alt="" loading="lazy" className="size-10 shrink-0 rounded-lg object-cover" />
                    <div className="min-w-0"><p className="line-clamp-1 font-semibold text-stone-900">{cleanName(p)}</p><p className="text-[11px] text-stone-400">{catOf(p)} · {item} · 옵션 {p.options.length}개 · 마감 {p.deadline}</p></div>
                  </div>
                </td>
                <td className="px-2 py-2.5 text-right tabular-nums text-stone-700">{won(minPrice(p))}</td>
                <td className="px-2 py-2.5 text-right tabular-nums text-stone-700">{won(sellPrice(p))}</td>
                <td className="px-2 py-2.5 text-right font-bold tabular-nums text-emerald-700">{m}%</td>
                <td className="px-2 py-2.5 text-center text-xs">{r && r.current.recent.length > 1 ? <span className="inline-flex items-center gap-1.5"><Sparkline values={r.current.recent} width={48} height={18} /><span className={tone(r.current.growth)}>{growthText(r.current.growth)}</span></span> : <span className="text-stone-300">–</span>}</td>
                <td className="px-2 py-2.5 text-center"><span className="rounded-full bg-stone-900 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white">{score}</span></td>
                <td className="px-4 py-2.5 text-right"><button type="button" disabled={auto} onClick={() => onPick(p, item)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40">선택</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > limit && <button type="button" onClick={() => setLimit((x) => x + 30)} className="w-full border-t border-stone-200 py-3 text-sm font-semibold text-stone-600 hover:bg-stone-50">더 보기 ({list.length - limit}개 남음)</button>}
    </Glass>
  );
}

const Metric = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="rounded-xl bg-stone-50 px-1 py-2">
    <dt className="text-[10px] text-stone-400">{label}</dt>
    <dd className="mt-0.5 text-[13px] font-bold tabular-nums text-stone-900">{children}</dd>
  </div>
);

/* ───────── 2. B2B 선택 ───────── */
function Supply({ item, auto, onPick }: { item: string; auto: boolean; onPick: (p: Product) => void }) {
  const [ready, setReady] = useState(false);
  const [info, setInfo] = useState<Product | null>(null);
  const list = useMemo(() => [...b2bFor(item)].sort((a, b) => marginOf(b) - marginOf(a)), [item]);
  const market = useMarket(item);
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    if (!ready || !auto) return;
    const t = setTimeout(() => pick.current(list[0]), 1500);
    return () => clearTimeout(t);
  }, [ready, auto, list]);
  return (
    <div className="space-y-5">
      <AiRun title={`윙스팜 B2B '${item}' 상품 ${list.length}개 비교`} onDone={() => setReady(true)} ms={550}
        lines={["공급가·옵션·발주마감 불러오기", "쿠팡 검색 상위 경쟁 상품 시장가 조회", "쿠팡 판매 수수료 10.8% 반영", "배송비·도서산간 조건 반영", "추천 판매가와 건당 마진 계산"]} />
      {ready && list.length > 0 && <MarketPanel item={item} products={list} />}
      {ready && (
        <div className="grid gap-4 md:grid-cols-2">
          {list.map((p, i) => (
            <div key={p.id} style={{ animationDelay: `${i * 90}ms` }}
              className="wf-up group overflow-hidden rounded-3xl border border-stone-200/80 bg-white transition hover:border-emerald-400/40 hover:shadow-[0_20px_40px_-28px_rgba(6,95,70,.45)]">
              <button type="button" onClick={() => setInfo(p)} className="relative block w-full text-left" aria-label={`${cleanName(p)} 상품 정보 보기`}>
                <img src={imageUrl(p.image)} alt="" className="aspect-[16/9] w-full object-cover opacity-90 transition duration-500 group-hover:scale-[1.03] group-hover:opacity-100" loading="lazy" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                {i === 0 && <span className="absolute left-4 top-4 rounded-full bg-gradient-to-r from-amber-200 to-amber-400 px-2.5 py-1 text-[10px] font-extrabold text-amber-950">AI 추천 · 마진 1위</span>}
                <p className="absolute inset-x-4 bottom-3 line-clamp-2 text-base font-extrabold text-white">{cleanName(p)}</p>
              </button>
              <div className="grid grid-cols-3 gap-2 p-4 text-center">
                <div><p className="text-[10px] text-stone-400">공급가</p><p className="text-sm font-bold">{won(minPrice(p))}</p></div>
                <div><p className="text-[10px] text-stone-400">추천 판매가</p><p className="text-sm font-bold">{won(sellPrice(p))}</p></div>
                <div><p className="text-[10px] text-stone-400">건당 마진</p><p className="text-sm font-extrabold text-emerald-700">{won(marginOf(p))}</p></div>
              </div>
              {market.data && <MarketLine price={sellPrice(p)} stats={market.data.stats} />}
              <p className="border-t border-stone-200 px-4 py-2.5 text-[11px] text-stone-500">배송 {p.shipping} · {p.carrier} · 발주마감 {p.deadline} · 옵션 {p.options.length}개</p>
              <div className="flex gap-2 border-t border-stone-200 p-3">
                <button type="button" onClick={() => setInfo(p)} className="flex-1 rounded-xl border border-stone-200 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50">상품 정보</button>
                <button type="button" disabled={auto} onClick={() => onPick(p)} className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">이 상품 선택</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {info && <ProductInfo p={info} onClose={() => setInfo(null)} onPick={auto ? undefined : () => { setInfo(null); onPick(info); }} />}
    </div>
  );
}

/* ───────── 쿠팡 경쟁 시장가 (쿠팡 파트너스 검색) ───────── */
type MarketItem = { rank: number; title: string; price: number; kg: number | null; perKg: number | null; rocket: boolean; freeShip: boolean; image: string; link: string };
type MarketStats = { min: number; median: number; max: number; avg: number; rocket: number; n: number };
const marketFetch = new Map<string, Promise<{ items?: MarketItem[]; error?: string }>>();
/** 쿠팡 검색 결과 (같은 검색어는 화면 안에서 한 번만 부른다). kg 를 주면 비슷한 중량 상품이 3개 이상일 때 그것만으로 시세를 낸다 */
const getMarket = (q: string) => {
  if (!marketFetch.has(q)) marketFetch.set(q, fetch(`/api/pipeline/market?q=${encodeURIComponent(q)}`).then(async (r) => { const j = await r.json(); if (!r.ok) marketFetch.delete(q); return r.ok ? j : { error: j.error }; }).catch(() => { marketFetch.delete(q); return { error: "시장가를 불러오지 못했어요." }; }));
  return marketFetch.get(q)!;
};
/** 옵션 검색 결과가 5개 미만이면 품목 검색(fallback)을 합쳐서 본다 */
function useMarket(q: string, kg: number | null = null, fallback?: string) {
  const [state, setState] = useState<{ data?: { items: MarketItem[]; stats: MarketStats; basis: string }; error?: string }>({});
  useEffect(() => {
    let off = false;
    setState({});
    getMarket(q).then(async (first) => {
      let j = first;
      let merged = false;
      if (fallback && fallback !== q && (first.items?.length ?? 0) < 5) {
        const more = await getMarket(fallback);
        const seen = new Set((first.items ?? []).map((i) => i.link));
        const items = [...(first.items ?? []), ...(more.items ?? []).filter((i) => !seen.has(i.link))];
        j = items.length ? { items } : first.error ? first : more;
        merged = (more.items?.length ?? 0) > 0;
      }
      if (off) return;
      if (j.error || !j.items?.length) return setState({ error: j.error ?? "쿠팡 검색 결과가 없어요." });
      const same = kg ? j.items.filter((i) => similarWeight(i.kg, kg)) : [];
      const base = same.length >= 3 ? same : j.items;
      const prices = base.map((i) => i.price).sort((a, b) => a - b);
      const stats = { min: prices[0], max: prices.at(-1)!, median: prices[Math.floor(prices.length / 2)], avg: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length), rocket: j.items.filter((i) => i.rocket).length, n: base.length };
      setState({ data: { items: j.items, stats, basis: same.length >= 3 ? `비슷한 중량(${kg}kg±35%) ${same.length}개 기준` : merged ? `옵션·'${fallback}' 검색 ${j.items.length}개 기준` : `검색 상위 ${j.items.length}개 기준` } });
    });
    return () => { off = true; };
  }, [q, kg, fallback]);
  return state;
}
const sellOf = (price: number, p: Product) => targetSell(price, shipCost(p));

/** 우리 판매가가 쿠팡 상위 상품 가격 중 어디쯤인지 (0 = 제일 쌈) */
const position = (price: number, s: MarketStats) => Math.round(((price - s.min) / Math.max(1, s.max - s.min)) * 100);

function MarketLine({ price, stats }: { price: number; stats: MarketStats }) {
  const d = price / stats.median - 1;
  return (
    <p className={`border-t border-stone-200 px-4 py-2 text-[11px] font-semibold ${d <= 0 ? "text-emerald-700" : "text-amber-700"}`}>
      쿠팡 시장 중간가 {won(stats.median)} 대비 {growthText(d)} · {d <= 0 ? "가격 경쟁력 있음" : "상세페이지로 품질 차별화 필요"}
    </p>
  );
}

function MarketPanel({ item, products }: { item: string; products: Product[] }) {
  const [focusId, setFocusId] = useState(products[0]?.id);
  const [optIdx, setOptIdx] = useState(0);
  const ours = products.find((p) => p.id === focusId) ?? products[0];
  const option = ours?.options[optIdx] ?? ours?.options[0];
  const q = ours && option ? marketQuery(option.name.includes(item) ? option.name : `${item} ${option.name}`) || item : item;
  const kg = option ? weightKg(option.name) ?? weightKg(ours!.name) : null;
  const market = useMarket(q, kg, item);
  const picker = (
    <div className="space-y-2 border-b border-stone-200 p-5">
      <p className="text-[11px] font-bold text-stone-500">분석할 B2B 상품 · 옵션</p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {products.map((p) => (
          <button key={p.id} type="button" onClick={() => { setFocusId(p.id); setOptIdx(0); }}
            className={`flex shrink-0 items-center gap-2 rounded-xl border py-1.5 pl-1.5 pr-3 text-left text-xs transition ${p.id === ours?.id ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white text-stone-700 hover:border-emerald-300"}`}>
            <img src={imageUrl(p.image)} alt="" className="size-8 rounded-lg object-cover" />
            <span className="max-w-40 truncate font-semibold">{cleanName(p)}</span>
          </button>
        ))}
      </div>
      {ours && ours.options.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {ours.options.map((o, i) => (
            <button key={o.name} type="button" onClick={() => setOptIdx(i)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${i === optIdx ? "bg-emerald-600 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"}`}>
              {o.name.split("/").at(-1)!.trim()} · {won(o.price)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  const head = (
    <div className="flex flex-wrap items-center gap-3 border-b border-stone-200 p-5">
      <span className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-rose-500 to-orange-400 text-lg font-black text-white">C</span>
      <div className="mr-auto">
        <p className="text-[11px] font-bold tracking-[0.18em] text-rose-600">COUPANG MARKET</p>
        <h3 className="text-base font-extrabold text-stone-900">쿠팡 옵션별 경쟁 시장가 분석</h3>
        <p className="text-xs text-stone-500">쿠팡 검색어 '{q}' · {market.data?.basis ?? "조회 중"} · 쿠팡 파트너스 실시간</p>
      </div>
    </div>
  );
  if (market.error) return <Glass className="overflow-hidden">{head}{picker}<p className="p-5 text-sm text-stone-500">쿠팡 시장가: {market.error}</p></Glass>;
  if (!market.data) return <Glass className="overflow-hidden">{head}{picker}<p className="flex items-center gap-3 p-5 text-sm text-stone-500"><AiOrb size={24} busy />쿠팡에서 '{q}' 경쟁 상품을 찾는 중이에요…</p></Glass>;
  const { items, stats } = market.data;
  const mine = ours && option ? sellOf(option.price, ours) : null;
  // 우리 판매가가 범위 밖이면 막대를 넓혀 함께 보이게
  const scale = mine ? { ...stats, min: Math.min(stats.min, mine), max: Math.max(stats.max, mine) } : stats;
  const pos = mine ? position(mine, scale) : null;
  const diff = mine ? mine / stats.median - 1 : 0;
  const advice = !mine ? "" : diff <= -0.1
    ? `추천 판매가 ${won(mine)}는 쿠팡 상위 상품 중간가보다 ${Math.round(-diff * 100)}% 낮아요. 가격으로 바로 경쟁할 수 있으니 '산지 직송·당일 출고'를 강조하세요.`
    : diff <= 0.1
      ? `추천 판매가 ${won(mine)}는 쿠팡 중간가와 비슷해요. 가격보다 상세페이지 신뢰(산지·크기·리뷰 사진)로 차별화하세요.`
      : diff <= 0.5
        ? `추천 판매가 ${won(mine)}는 중간가보다 ${Math.round(diff * 100)}% 높아요. 프리미엄 등급·선물 포장으로 포지션을 잡거나 판매가를 낮춰 보세요.`
        : `추천 판매가 ${won(mine)}는 중간가보다 ${Math.round(diff * 100)}% 높아요. 쿠팡 상위에는 규격·중량이 다른 상품(소용량·유사 품목)이 섞여 있어, 같은 크기 상품끼리 비교해야 해요. 대용량·특품이라면 '프리미엄·선물용'으로 포지션을 잡고, 소용량 옵션을 따로 만들어 가격 경쟁도 함께 하세요.`;
  return (
    <Glass className="wf-up overflow-hidden">
      {head}
      {picker}
      {mine !== null && pos !== null && (() => {
        const cheap = diff <= 0, near = Math.abs(diff) <= 0.1;
        const tone = cheap ? "emerald" : near ? "amber" : "rose";
        const C = { emerald: ["from-emerald-500 to-teal-500", "text-emerald-600", "bg-emerald-50 ring-emerald-200 text-emerald-800"], amber: ["from-amber-400 to-orange-400", "text-amber-600", "bg-amber-50 ring-amber-200 text-amber-800"], rose: ["from-rose-500 to-orange-500", "text-rose-600", "bg-rose-50 ring-rose-200 text-rose-800"] }[tone];
        const label = cheap ? (diff <= -0.1 ? "쿠팡보다 저렴 · 가격 경쟁력 ↑" : "쿠팡 중간가 수준") : near ? "쿠팡 중간가 수준" : "쿠팡보다 비쌈 · 차별화 필요";
        const medPos = position(stats.median, scale);
        return (
          <div className="p-5 pb-6">
            <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_1.1fr]">
              <div className="rounded-2xl bg-stone-900 p-5 text-white shadow-[0_20px_40px_-20px_rgba(0,0,0,.5)]">
                <p className="text-xs font-semibold text-white/60">우리 추천 판매가</p>
                <p className="mt-1 text-3xl font-black tabular-nums tracking-tight"><CountTo value={mine} />원</p>
                <p className="mt-1 truncate text-[11px] text-white/50">{option?.name} · 공급가 {won(option?.price ?? 0)}</p>
              </div>
              <div className="hidden items-center text-2xl font-black text-stone-300 md:flex">vs</div>
              <div className="rounded-2xl border-2 border-stone-200 bg-white p-5">
                <p className="text-xs font-semibold text-stone-500">쿠팡 시장 중간가</p>
                <p className="mt-1 text-3xl font-black tabular-nums tracking-tight text-stone-900"><CountTo value={stats.median} />원</p>
                <p className="mt-1 text-[11px] text-stone-400">{market.data.basis}</p>
              </div>
              <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-br p-5 text-white ${C[0]}`}>
                <p className="text-xs font-semibold text-white/80">시장가 대비</p>
                <p className="mt-1 text-4xl font-black tabular-nums tracking-tight">{growthText(diff)}</p>
                <p className="mt-1 text-[12px] font-bold">{label}</p>
                <span className="wf-anim pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent" style={{ animation: "wf-scan 2.4s linear infinite" }} />
              </div>
            </div>

            <div className="relative mt-12">
              <div className="h-4 rounded-full bg-gradient-to-r from-emerald-300 via-amber-200 to-rose-300 shadow-inner" />
              {items.map((i) => <span key={i.link} className="absolute top-2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-2 ring-stone-400" style={{ left: `${position(i.price, scale)}%` }} title={`${i.rank}위 ${won(i.price)}`} />)}
              <span className="absolute top-2 h-7 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-stone-500" style={{ left: `${medPos}%` }} />
              <span className="absolute top-6 -translate-x-1/2 whitespace-nowrap text-[11px] font-bold text-stone-500" style={{ left: `${medPos}%` }}>중간가 {won(stats.median)}</span>
              <span className="absolute top-2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${pos}%` }}>
                <span className="wf-anim absolute inset-0 rounded-full bg-stone-900/30" style={{ animation: "wf-pulse 1.6s ease-in-out infinite" }} />
                <span className="relative block size-6 rounded-full bg-stone-900 ring-4 ring-white" />
              </span>
              <span className={`absolute -top-10 whitespace-nowrap rounded-lg bg-stone-900 px-2.5 py-1 text-xs font-bold text-white shadow-lg ${pos > 85 ? "-translate-x-full" : pos < 15 ? "" : "-translate-x-1/2"}`} style={{ left: `${pos}%` }}>우리 {won(mine)}</span>
            </div>
            <div className="mt-7 flex justify-between text-[11px] text-stone-400"><span>{won(scale.min)}</span><span>흰 점 = 쿠팡 경쟁 상품 {stats.n}개</span><span>{won(scale.max)}</span></div>

            <div className={`mt-4 flex gap-3 rounded-2xl p-4 ring-1 ${C[2]}`}><AiOrb size={28} /><div><p className="text-xs font-extrabold">AI 가격 전략</p><p className="mt-0.5 text-sm leading-relaxed text-stone-800"><Typewriter text={advice} /></p></div></div>
          </div>
        );
      })()}
      <div className="grid grid-cols-2 gap-3 px-5 pb-5 md:grid-cols-5">
        {[["최저가", won(stats.min)], ["중간가", won(stats.median)], ["평균가", won(stats.avg)], ["최고가", won(stats.max)], ["로켓배송", `${stats.rocket} / ${stats.n}개`]].map(([l, v]) => (
          <div key={l} className="rounded-2xl bg-stone-50 p-3"><p className="text-[11px] text-stone-400">{l}</p><p className="mt-0.5 text-base font-extrabold tabular-nums text-stone-900">{v}</p></div>
        ))}
      </div>
      <ul className="divide-y divide-stone-100 border-t border-stone-200">
        {items.map((i) => (
          <li key={i.link}>
            <a href={i.link} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-5 py-2.5 hover:bg-stone-50">
              <span className="w-5 text-center text-xs font-bold tabular-nums text-stone-400">{i.rank}</span>
              <img src={i.image} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg object-cover" />
              <p className="min-w-0 flex-1 truncate text-sm text-stone-800">{i.title}</p>
              {i.rocket && <span className="shrink-0 rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700">로켓</span>}
              {i.freeShip && <span className="shrink-0 rounded-md bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-500">무료배송</span>}
              <span className="w-24 shrink-0 text-right text-sm font-bold tabular-nums text-stone-900">{won(i.price)}</span>
            </a>
          </li>
        ))}
      </ul>
    </Glass>
  );
}

/** 옵션 하나의 쿠팡 시장 중간가와 우리 판매가 차이 (표의 칸 2개) */
function OptionMarketCells({ name, sell, kg }: { name: string; sell: number; kg: number | null }) {
  const m = useMarket(marketQuery(name), kg);
  if (!m.data) return <td colSpan={2} className="px-4 py-2.5 text-right text-xs text-stone-400">{m.error ? "–" : "조회 중…"}</td>;
  const d = sell / m.data.stats.median - 1;
  return (
    <>
      <td className="px-4 py-2.5 text-right tabular-nums" title={m.data.basis}>{won(m.data.stats.median)}</td>
      <td className={`px-4 py-2.5 text-right font-bold tabular-nums ${d <= 0.1 ? "text-emerald-700" : "text-rose-600"}`}>{growthText(d)}</td>
    </>
  );
}

/** B2B 상품 상세 팝업: 옵션별 공급가·추천 판매가·마진, 배송 조건, 상품 설명 */
function ProductInfo({ p, onClose, onPick }: { p: Product; onClose: () => void; onPick?: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const optSell = (price: number) => targetSell(price, shipCost(p));
  const optMargin = (price: number) => { const s = optSell(price); return s - price - shipCost(p) - Math.round(s * FEE); };
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`${cleanName(p)} 상품 정보`}>
      <button type="button" aria-label="닫기" onClick={onClose} className="absolute inset-0 bg-stone-900/40 backdrop-blur-sm" />
      <div className="wf-up relative flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-[0_40px_100px_-30px_rgba(0,0,0,.45)]">
        <div className="grid shrink-0 gap-0 md:grid-cols-[17rem_1fr]">
          <img src={imageUrl(p.image)} alt="" className="aspect-square w-full object-cover md:h-full" />
          <div className="p-6">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold tracking-[0.18em] text-emerald-700">WINGSFARM B2B · {p.category}</p>
                <h3 className="mt-1 text-xl font-extrabold leading-snug tracking-tight text-stone-900">{p.name}</h3>
              </div>
              <button type="button" onClick={onClose} aria-label="닫기" className="grid size-9 shrink-0 place-items-center rounded-full bg-stone-100 text-stone-500 hover:bg-stone-200 hover:text-stone-900">✕</button>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
              <div><dt className="text-[11px] text-stone-400">공급가</dt><dd className="font-bold text-stone-900">{won(minPrice(p))}~</dd></div>
              <div><dt className="text-[11px] text-stone-400">추천 판매가</dt><dd className="font-bold text-stone-900">{won(sellPrice(p))}~</dd></div>
              <div><dt className="text-[11px] text-stone-400">택배사</dt><dd className="text-stone-700">{p.carrier}</dd></div>
              <div><dt className="text-[11px] text-stone-400">발주 마감</dt><dd className="text-stone-700">매일 {p.deadline}</dd></div>
              <div><dt className="text-[11px] text-stone-400">배송비</dt><dd className="text-stone-700">{p.baseShipping}</dd></div>
              <div><dt className="text-[11px] text-stone-400">과세</dt><dd className="text-stone-700">{p.tax}</dd></div>
              <div className="col-span-2"><dt className="text-[11px] text-stone-400">제주·도서산간</dt><dd className="text-stone-700">{p.islandShipping}</dd></div>
            </dl>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-stone-200 p-6">
          <h4 className="text-sm font-bold text-stone-900">옵션별 가격 <span className="font-medium text-stone-400">· 쿠팡 수수료 10.8%·배송비 반영</span></h4>
          <div className="mt-3 overflow-hidden rounded-2xl border border-stone-200">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-left text-[11px] text-stone-500">
                <tr><th className="px-4 py-2.5">옵션</th><th className="px-4 py-2.5 text-right">공급가</th><th className="px-4 py-2.5 text-right">추천 판매가</th><th className="px-4 py-2.5 text-right">건당 마진</th><th className="px-4 py-2.5 text-right">쿠팡 시장 중간가</th><th className="px-4 py-2.5 text-right">시장가 대비</th></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {p.options.map((o) => (
                  <tr key={o.name}>
                    <td className="px-4 py-2.5 text-stone-800">{o.name.replace(p.name, "").replace(/^\s*\/\s*/, "") || o.name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{won(o.price)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{won(optSell(o.price))}</td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums text-emerald-700">{won(optMargin(o.price))}</td>
                    <OptionMarketCells name={o.name} sell={optSell(o.price)} kg={weightKg(o.name) ?? weightKg(p.name)} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {p.note && <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{p.note}</p>}
          <h4 className="mt-5 text-sm font-bold text-stone-900">상품 설명</h4>
          <p className="mt-2 whitespace-pre-line rounded-2xl bg-stone-50 p-4 text-[13px] leading-relaxed text-stone-700">{p.description}</p>
          <h4 className="mt-5 text-sm font-bold text-stone-900">CS · 배송 · 환불 규정</h4>
          <p className="mt-2 whitespace-pre-line rounded-2xl bg-stone-50 p-4 text-[13px] leading-relaxed text-stone-600">{CS_TAIL}</p>
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-stone-200 bg-white p-4">
          <button type="button" onClick={onClose} className="rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50">닫기</button>
          {onPick && <button type="button" onClick={onPick} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700">이 상품 선택 →</button>}
        </div>
      </div>
    </div>
  );
}

/* ───────── 3. 상세페이지 (윙스팜AI 상세페이지 기능 그대로) ───────── */
const LEVER = "/api/lever/functions/v1";
async function lever<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${LEVER}${path}`, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.isSuccess === false) throw new Error(j.message || `상세페이지 서버 오류(${r.status})`);
  return (j.data ?? j) as T;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const JOB_LABEL: Record<string, string> = {
  context_pending: "상품 특징 정리 대기", context_processing: "AI가 상품 특징을 정리하는 중",
  ai_pending: "문구 작성 대기", ai_processing: "AI가 섹션별 문구를 쓰는 중", ai_completed: "문구 완성 · 저장 준비",
  saving_pending: "저장 대기", saving_processing: "상세페이지 저장 중", completed: "완성",
};

/** 상세페이지 템플릿 8칸 (윙스팜AI 상세페이지 짧은 구성) */
const BUILD_SECTIONS = ["메인 비주얼", "문제 제기", "호기심 유발", "핵심 포인트", "상품 특징", "상세 정보", "고객 후기", "구매 안내"];

/**
 * 실제 AI가 문구를 쓰는 1~2분 동안 보여 주는 제작 장면.
 * 섹션 카드가 하나씩 채워지고, 휴대폰 화면에 상세페이지가 쌓이고, AI가 고른 특징이 칩으로 날아온다.
 * shortcut: 진행은 시간·작업 상태로 흉내 낸다(서버가 섹션별 진행을 알려 주지 않음). 실제 완성되면 편집기로 바뀐다.
 */
function Building({ product, item, keywords, status }: { product: Product; item: string; keywords: string[]; status: string }) {
  const [sec, setSec] = useState(0);
  const [kw, setKw] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  // 문구 작성 단계에 들어가면 섹션을 차례로, 저장 단계면 끝까지
  const writing = /^(ai_|saving_)/.test(status);
  useEffect(() => { const t = setInterval(() => setElapsed((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const cap = status.startsWith("saving") || status === "ai_completed" ? BUILD_SECTIONS.length : writing ? BUILD_SECTIONS.length - 1 : 1;
    if (sec >= cap) return;
    const t = setTimeout(() => setSec((x) => x + 1), writing ? 4200 : 2500);
    return () => clearTimeout(t);
  }, [sec, status, writing]);
  useEffect(() => {
    if (kw >= keywords.length) return;
    const t = setTimeout(() => setKw((x) => x + 1), 280);
    return () => clearTimeout(t);
  }, [kw, keywords.length]);
  const name = cleanName(product);
  const lines = [`지금 가장 맛있는 ${item}`, `이런 ${item}, 받아 보셨나요?`, "왜 다들 여기서 살까요", "POINT 01 · 산지 직송", name, "상품 정보 한눈에", "먼저 드셔 본 분들의 이야기", "지금 주문하면 이렇게 와요"];
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_19rem]">
      <div className="space-y-4">
        {/* 섹션 제작판 */}
        <Glass className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold">AI가 8칸 상세페이지를 짓는 중</p>
            <span className="font-mono text-xs text-stone-500">보통 1~2분 · {mm}:{ss}</span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {BUILD_SECTIONS.map((t, i) => {
              const done = i < sec;
              const now = i === sec;
              return (
                <div key={t} className={`relative overflow-hidden rounded-2xl border p-3 transition duration-500 ${done ? "border-emerald-200 bg-emerald-50" : now ? "border-emerald-400 bg-white shadow-[0_10px_24px_-14px_rgba(5,150,105,.6)]" : "border-stone-200 bg-stone-50/60"}`}>
                  {now && <span className="wf-anim absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-emerald-200/50 to-transparent" style={{ animation: "wf-scan 1.3s linear infinite" }} />}
                  <div className="relative flex items-center gap-2">
                    <span className={`grid size-6 place-items-center rounded-full text-[11px] font-bold ${done ? "bg-emerald-600 text-white" : now ? "bg-emerald-100 text-emerald-800" : "bg-white text-stone-400 ring-1 ring-stone-200"}`}>{done ? "✓" : i + 1}</span>
                    <span className={`text-xs font-bold ${done || now ? "text-stone-900" : "text-stone-400"}`}>{t}</span>
                  </div>
                  <div className="relative mt-2.5 space-y-1.5">
                    <span className={`block h-1.5 rounded-full ${done ? "bg-emerald-300" : now ? "bg-emerald-200" : "bg-stone-200/70"}`} style={{ width: done ? "90%" : now ? "60%" : "75%" }} />
                    <span className={`block h-1.5 rounded-full ${done ? "bg-emerald-200" : "bg-stone-200/70"}`} style={{ width: done ? "65%" : "50%" }} />
                  </div>
                  <p className="relative mt-2 text-[10px] font-semibold text-stone-500">{done ? "작성 완료" : now ? (writing ? "문구 쓰는 중…" : "구성 잡는 중…") : "대기"}</p>
                </div>
              );
            })}
          </div>
        </Glass>
        {/* AI가 고른 특징 */}
        <Glass className="p-5">
          <p className="text-sm font-bold">AI가 고른 판매 포인트 <span className="font-medium text-stone-400">{keywords.length ? `${Math.min(kw, keywords.length)} / ${keywords.length}` : "고르는 중…"}</span></p>
          <div className="mt-3 flex min-h-[3rem] flex-wrap gap-1.5">
            {keywords.slice(0, kw).map((k, i) => (
              <span key={`${k}${i}`} className="wf-up rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">#{k}</span>
            ))}
            {!keywords.length && [0, 1, 2, 3, 4].map((i) => <span key={i} className="wf-anim h-6 w-16 rounded-full bg-stone-100" style={{ animation: `wf-pulse 1.2s ${i * 0.12}s ease-in-out infinite` }} />)}
          </div>
        </Glass>
      </div>
      {/* 휴대폰: 상세페이지가 쌓임 */}
      <div className="mx-auto w-full max-w-[19rem]">
        <div className="rounded-[2.4rem] border border-stone-300 bg-stone-900 p-2.5 shadow-[0_40px_80px_-30px_rgba(16,120,80,.45)]">
          <div className="relative h-[33rem] overflow-hidden rounded-[2rem] bg-white">
            <div className="absolute inset-x-0 top-0 transition-transform duration-700" style={{ transform: `translateY(-${Math.max(0, sec - 2) * 92}px)` }}>
              <div className="relative">
                <img src={imageUrl(product.image)} alt="" className="aspect-square w-full object-cover" />
                <span className="wf-anim absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent" style={{ animation: "wf-scan 1.8s linear infinite" }} />
              </div>
              {lines.slice(0, sec + 1).map((l, i) => (
                <div key={l} className={`wf-up px-5 py-5 text-center ${i % 2 ? "bg-stone-50" : "bg-white"}`}>
                  {i === 0 && <p className="text-[9px] font-bold tracking-[0.22em] text-emerald-700">WINGSFARM</p>}
                  <p className={`${i === 0 ? "mt-1 text-lg" : "text-sm"} font-extrabold tracking-tight text-stone-900`}>{i === sec ? <Typewriter text={l} speed={40} /> : l}</p>
                  <div className="mx-auto mt-2 space-y-1">
                    <span className="mx-auto block h-1.5 w-4/5 rounded-full bg-stone-200" />
                    <span className="mx-auto block h-1.5 w-3/5 rounded-full bg-stone-200" />
                  </div>
                </div>
              ))}
            </div>
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-gradient-to-t from-white via-white/95 to-transparent pb-4 pt-10">
              <AiOrb size={22} busy />
              <span className="text-xs font-semibold text-emerald-800">AI가 {BUILD_SECTIONS[Math.min(sec, BUILD_SECTIONS.length - 1)]} 쓰는 중</span>
            </div>
          </div>
        </div>
        <p className="mt-3 text-center text-[11px] text-stone-400">완성되면 실제 편집기로 바뀌어요</p>
      </div>
    </div>
  );
}

/**
 * 고른 B2B 상품으로 윙스팜AI 상세페이지 프로젝트를 만들고(템플릿 → AI 특징 고르기 → AI 문구),
 * 끝나면 그 편집기를 그대로 띄운다. 만든 프로젝트 id 는 위(페이지)에 보관해 단계를 오가도 다시 만들지 않는다.
 */
function Content({ product, item, auto, projectId, onProject, onDone }: {
  product: Product; item: string; auto: boolean; projectId: string | null; onProject: (id: string) => void; onDone: () => void;
}) {
  const name = cleanName(product);
  const [log, setLog] = useState<string[]>([]);
  const [status, setStatus] = useState(projectId ? "completed" : "starting");
  const creating = useRef(false);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState(false);
  const [keywords, setKeywords] = useState<string[]>([]);
  // 이미 만든 상세페이지로 돌아온 경우엔 팝업을 저절로 열지 않는다
  const projectWasReady = useRef(!!projectId);
  const started = useRef(false);
  const finish = useRef(onDone);
  finish.current = onDone;
  const done = status === "completed";

  useEffect(() => {
    if ((projectId && !creating.current) || started.current) return;
    started.current = true;
    creating.current = true;
    const push = (t: string) => setLog((l) => [...l, t]);
    (async () => {
      try {
        push(`'${name}' 상세페이지 프로젝트 만들기 (농수산물 템플릿)`);
        // 윙스팜 B2B 상품 사진을 상세페이지 저장소로 옮겨 AI 문구·AI 사진의 참고 사진으로 쓴다
        const photo = await fetch("/api/pipeline/product-image", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: imageUrl(product.image) }) })
          .then((r) => (r.ok ? r.json() : null)).then((j: { path?: string } | null) => j?.path ?? null).catch(() => null);
        push(photo ? "B2B 상품 사진을 참고 사진으로 등록" : "상품 사진 없이 진행");
        const proj = await lever<{ id: string }>("/projects", { method: "POST", body: JSON.stringify({ productName: name, categoryId: "agri", length: "short" }) });
        onProject(proj.id); // 만들자마자 프로젝트에 연결 (생성 중에 목록으로 나가도 잃지 않게)
        push("AI가 상품 특징 키워드 고르는 중");
        const picked = await lever<{ groups: { name: string; keywords: string[] }[] }>(`/projects/${proj.id}/generate/keyword-picks`, { method: "POST" }).catch(() => ({ groups: [] }));
        setKeywords(picked.groups.flatMap((g) => g.keywords));
        push(picked.groups.length ? `특징 ${picked.groups.reduce((n, g) => n + g.keywords.length, 0)}개 선택 · AI 문구 작성 시작` : "상품명으로 AI 문구 작성 시작");
        // 윙스팜AI 상세페이지는 업체명이 필요하다: 쿠팡 연결 설정의 사업자 이름, 없으면 '윙스팜'
        const company = await fetch("/api/coupang-center/connect").then((r) => r.json()).then((c: { businessName?: string }) => c.businessName?.trim()).catch(() => "") || "윙스팜";
        const job = await lever<{ id: string }>(`/projects/${proj.id}/generate`, {
          method: "POST",
          body: JSON.stringify({
            companyName: company, productImageUrls: photo ? [photo] : [], generationMethod: "keyword_selection",
            generationData: { keywordSelection: { keywordData: picked.groups.length ? { groups: picked.groups } : undefined, customFeatures: picked.groups.length ? "" : `${name} · ${product.description.slice(0, 200)}` } },
          }),
        });
        let confirmed = false;
        for (let i = 0; i < 150; i++) {
          await wait(2000);
          const st = await lever<{ status: string }>(`/projects/generation/${job.id}`);
          setStatus(st.status);
          if (st.status.endsWith("_failed")) throw new Error("AI 문구 작성에 실패했어요. 다시 시도해 주세요.");
          if (st.status === "ai_completed" && !confirmed) {
            confirmed = true;
            await lever(`/projects/generation/${job.id}/confirm`, { method: "POST", body: JSON.stringify({ mode: "overwrite" }) });
          }
          if (st.status === "completed") break;
        }
        push("상세페이지 완성 · 편집기를 열어요");
        setStatus("completed");
      } catch (e) {
        setError(e instanceof Error ? e.message : "상세페이지를 만들지 못했어요.");
      }
    })();
  }, [projectId, name, product.description, product.image, onProject]);

  useEffect(() => { if (done && !projectWasReady.current) { const t = setTimeout(() => setEditor(true), 400); return () => clearTimeout(t); } }, [done]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === "wingsfarm:pipeline-next") { setEditor(false); finish.current(); }
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);
  useEffect(() => { if (done && auto) { const t = setTimeout(() => finish.current(), 6000); return () => clearTimeout(t); } }, [done, auto]);

  return (
    <div className="space-y-5">
      <Glass className="p-5">
        <div className="flex flex-wrap items-center gap-3">
          <AiOrb busy={!done && !error} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">{error ? "상세페이지를 만들지 못했어요" : done ? "상세페이지 완성 · 아래에서 바로 고칠 수 있어요" : JOB_LABEL[status] ?? "윙스팜AI 상세페이지 준비 중"}</p>
            <p className="text-xs text-stone-500">윙스팜AI 상세페이지 기능 · 농수산물 템플릿 · AI 문구 {item ? `· ${item}` : ""}</p>
          </div>
          {projectId && (
            <AppLink href={`/detail-page/${projectId}`} className="rounded-xl border border-stone-200 px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100">새 창에서 크게 편집 ↗</AppLink>
          )}
          {done && !auto && (
            <button type="button" onClick={onDone} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-extrabold text-white hover:bg-emerald-700">이 상세페이지로 쿠팡 등록 →</button>
          )}
        </div>
        {!done && !error && (
          <ul className="mt-4 space-y-1.5 font-mono text-[12.5px]">
            {log.map((l, k) => (
              <li key={l} className="flex items-center gap-2">
                {k < log.length - 1 ? <span className="text-emerald-600">✓</span> : <span className="wf-anim inline-block size-3 rounded-full border-2 border-emerald-500 border-t-transparent" style={{ animation: "wf-spin .7s linear infinite" }} />}
                <span className={k < log.length - 1 ? "text-stone-600" : "text-stone-900"}>{l}</span>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="mt-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error} · 설정에서 Gemini 키가 등록돼 있는지 확인해 주세요.</p>}
      </Glass>
      {!done && !error && <Building product={product} item={item} keywords={keywords} status={status} />}
      {done && projectId && !editor && (
        <button type="button" onClick={() => setEditor(true)} className="wf-up w-full rounded-3xl border border-dashed border-emerald-300 bg-emerald-50/60 py-6 text-sm font-bold text-emerald-800 hover:bg-emerald-50">상세페이지 크게 열기</button>
      )}
      {editor && projectId && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-stone-900/50 p-3 backdrop-blur-sm md:p-6" role="dialog" aria-modal="true" aria-label="상세페이지 편집기">
          <div className="wf-up flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-white shadow-[0_40px_120px_-30px_rgba(0,0,0,.6)]">
            <div className="flex shrink-0 items-center gap-3 border-b border-stone-200 px-5 py-3">
              <AiOrb size={26} />
              <div className="mr-auto min-w-0">
                <p className="truncate text-sm font-bold text-stone-900">{name} 상세페이지</p>
                <p className="text-[11px] text-stone-500">AI 문구 완성 · 빈 사진 자리는 B2B 상품 사진을 참고해 AI가 채워요 · 편집기 위쪽 [쿠팡 자동 등록]으로 다음 단계</p>
              </div>
              <button type="button" onClick={() => setEditor(false)} className="rounded-xl border border-stone-200 px-3.5 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50">닫기</button>
              <button type="button" onClick={() => { setEditor(false); onDone(); }} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-extrabold text-white hover:bg-emerald-700">쿠팡 자동 등록 →</button>
            </div>
            <iframe title="윙스팜AI 상세페이지 편집기" src={`/detail-page/${projectId}?ai=true&pipeline=1`} className="block min-h-0 w-full flex-1 border-0" />
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────── 4. 쿠팡 등록 + 마진 · 예약 판매 전략 ───────── */
const AD_DEFAULT = 5;
function Listing({ product, item, auto, detailId, onDone }: { product: Product; item: string; auto: boolean; detailId: string | null; onDone: () => void }) {
  const name = cleanName(product);
  const season = SEASON_ITEMS.find((s) => s.name === item);
  const sell = sellPrice(product);
  const supply = minPrice(product);
  const ship = shipCost(product);
  const [daily, setDaily] = useState(6);
  const [ad, setAd] = useState(AD_DEFAULT);
  const fee = Math.round(sell * FEE);
  const adCost = Math.round(sell * (ad / 100));
  const unit = sell - supply - ship - fee - adCost;
  const rate = Math.round((unit / sell) * 100);
  const [upload, setUpload] = useState(-1);
  const finish = useRef(onDone);
  finish.current = onDone;
  // shortcut: 직접 입력한 원산지는 저장하지 않는다. 다시 열면 또 입력해야 하면 프로젝트 데이터에 담는다.
  const [typed, setTyped] = useState("");
  const [entered, setEntered] = useState<string | null>(null);
  const origin = originOf(product) ?? entered;
  useEffect(() => { if (auto && origin && upload < 0) { const t = setTimeout(() => setUpload(0), 2200); return () => clearTimeout(t); } }, [auto, origin, upload]);
  useEffect(() => {
    if (upload < 0 || upload >= 100) return;
    const t = setTimeout(() => setUpload((u) => Math.min(100, u + 4)), 60);
    return () => clearTimeout(t);
  }, [upload]);
  useEffect(() => { if (upload >= 100 && auto) { const t = setTimeout(() => finish.current(), 1800); return () => clearTimeout(t); } }, [upload, auto]);

  const [preview, setPreview] = useState(false);
  const opt = (o: { name: string }) => o.name.replace(product.name, "").replace(/^\s*\/\s*/, "") || "기본";
  const optSell = (price: number) => targetSell(price, ship);
  const sections: { t: string; rows: [string, React.ReactNode][] }[] = [
    { t: "기본 정보", rows: [
      ["노출상품명", <b key="n">{`${name} 산지직송${name.includes(item) ? "" : ` ${item}`}`}</b>],
      ["등록상품명", `${name} (윙스팜 B2B ${product.id})`],
      ["카테고리", COUPANG_CATEGORY[product.category] ?? "식품 › 신선식품"],
      ["브랜드 · 제조사", "브랜드 없음 · 윙스팜 B2B 협력 산지"],
      ["검색어", searchKeywords(item, origin).join(", ")],
      ["판매 기간", season ? `상시 (제철 ${season.months.join("·")}월 집중)` : "상시"],
      ["성인 · 병행수입", "해당 없음"],
    ] },
    { t: "배송 · 반품", rows: [
      ["배송 방법", `일반 택배 · ${product.carrier}`],
      ["출고 소요일", `${product.deadline} 이전 주문 당일 출고 (산지 사정에 따라 1~3일)`],
      ["배송비", product.shipping === "무료" ? "무료배송" : `유료 ${won(ship)} · 묶음배송 가능`],
      ["제주 · 도서산간", product.islandShipping],
      ["출고지", "윙스팜 B2B 협력 산지 (위탁 배송)"],
      ["반품 · 교환", "신선식품 특성상 단순 변심 반품 불가 · 파손 시 수령 24시간 안 사진 접수"],
      ["반품 · 교환 배송비", "편도 5,000원 / 왕복 10,000원"],
    ] },
    { t: "상품고시정보 (농수산물)", rows: [
      ["품목 · 포장 단위", `${item} · ${opt(product.options[0])}`],
      ["생산자", "윙스팜 B2B 협력 산지"],
      ["원산지", origin ?? <b key="o" className="text-rose-600">입력 필요</b>],
      ["제조연월일 · 유통기한", "수확 후 당일~익일 출고 · 받는 즉시 냉장 보관 권장"],
      ["보관 방법 · 취급 주의", "직사광선을 피하고 서늘한 곳 · 냉장 보관"],
      ["소비자 상담", "쿠팡 판매자 문의 (윙스팜AI CS 자동 응대)"],
    ] },
    { t: "이미지 · 상세페이지", rows: [
      ["대표 이미지", <img key="i" src={imageUrl(product.image)} alt="" className="size-14 rounded-lg object-cover" />],
      ["상세페이지", detailId ? <button key="d" type="button" onClick={() => setPreview(true)} className="font-semibold text-emerald-700 underline-offset-2 hover:underline">윙스팜AI 상세페이지 미리보기 (3단계에서 만든 것)</button> : "3단계에서 만든 윙스팜AI 상세페이지"],
    ] },
  ];

  const peak = season ? season.months.slice(0, 2) : [];
  const nowM = new Date().getMonth() + 1;

  return (
    <div className="space-y-5">
      {preview && detailId && <DetailPreview id={detailId} onClose={() => setPreview(false)} />}
      <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
        {/* 쿠팡 등록서 전체 */}
        <Glass className="overflow-hidden">
          <div className="flex items-center gap-3 border-b border-stone-200 px-6 py-4">
            <span className="grid size-9 place-items-center rounded-xl bg-[#e52528] text-sm font-black text-white">C</span>
            <div className="flex-1"><p className="text-sm font-bold">쿠팡 상품 등록 정보</p><p className="text-xs text-stone-500">쿠팡 OPEN API 상품 생성에 그대로 들어가는 항목이에요</p></div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">AI 자동 입력</span>
          </div>
          <div className="divide-y divide-stone-200">
            {sections.map((sec, si) => (
              <section key={sec.t} className="wf-up px-6 py-4" style={{ animationDelay: `${si * 120}ms` }}>
                <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-700">{sec.t}</h4>
                <dl className="mt-2.5 space-y-2">
                  {sec.rows.map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[8.5rem_1fr] gap-3 text-sm">
                      <dt className="text-xs font-semibold text-stone-500">{k}</dt>
                      <dd className="text-stone-800">{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            <section className="px-6 py-4">
              <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-700">옵션 · 가격 · 재고</h4>
              <div className="mt-2.5 overflow-hidden rounded-2xl border border-stone-200">
                <table className="w-full text-sm">
                  <thead className="bg-stone-50 text-left text-[11px] text-stone-500">
                    <tr><th className="px-3 py-2">옵션</th><th className="px-3 py-2 text-right">정가</th><th className="px-3 py-2 text-right">판매가</th><th className="px-3 py-2 text-right">재고</th><th className="px-3 py-2 text-right">1인 최대</th></tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {product.options.map((o) => {
                      const sp = optSell(o.price);
                      return (
                        <tr key={o.name}>
                          <td className="px-3 py-2 text-stone-800">{opt(o)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-stone-400 line-through">{won(Math.round(sp * 1.15 / 100) * 100)}</td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">{won(sp)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">999</td>
                          <td className="px-3 py-2 text-right tabular-nums">10</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[11px] text-stone-400">재고는 윙스팜 B2B 공급 기준으로 자동 관리 · 정가는 판매가의 약 15% 위로 표시</p>
            </section>
          </div>
        </Glass>

        {/* 오른쪽: 마진 + 등록 */}
        <div className="space-y-5">
          <Glass className="p-5">
            <p className="text-sm font-bold">건당 마진 계산</p>
            <dl className="mt-3 space-y-1.5 text-sm">
              {([
                ["판매가", sell, false],
                ["공급가 (윙스팜 B2B)", -supply, false],
                ["배송비", -ship, false],
                ["쿠팡 수수료 10.8%", -fee, false],
                [`광고비 ${ad}%`, -adCost, false],
              ] as [string, number, boolean][]).map(([k, v]) => (
                <div key={k} className="flex justify-between"><dt className="text-stone-500">{k}</dt><dd className={`tabular-nums ${v < 0 ? "text-stone-600" : "font-bold text-stone-900"}`}>{v < 0 ? `−${won(-v)}` : won(v)}</dd></div>
              ))}
              <div className="flex justify-between border-t border-dashed border-stone-200 pt-2"><dt className="font-bold">건당 순이익</dt><dd className={`text-lg font-extrabold tabular-nums ${unit >= 0 ? "text-emerald-700" : "text-rose-600"}`}>{won(unit)} <span className="text-xs font-semibold text-stone-400">({rate}%)</span></dd></div>
            </dl>
            <label className="mt-4 block text-xs font-semibold text-stone-500">하루 예상 주문 <b className="text-stone-900">{daily}건</b>
              <input type="range" min={1} max={50} value={daily} onChange={(e) => setDaily(Number(e.target.value))} className="mt-1 w-full accent-emerald-600" />
            </label>
            <label className="mt-2 block text-xs font-semibold text-stone-500">광고비 비율 <b className="text-stone-900">{ad}%</b>
              <input type="range" min={0} max={20} value={ad} onChange={(e) => setAd(Number(e.target.value))} className="mt-1 w-full accent-emerald-600" />
            </label>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              {([["하루", 1], ["일주일", 7], ["한 달", 30]] as [string, number][]).map(([k, d]) => (
                <div key={k} className="rounded-2xl bg-emerald-50 px-2 py-3 ring-1 ring-emerald-100">
                  <p className="text-[11px] font-semibold text-emerald-800">{k} 예상 마진</p>
                  <p className="mt-1 text-[15px] font-extrabold tabular-nums text-stone-900"><CountTo value={unit * daily * d} format={(n) => (Math.abs(n) >= 10000 ? `${(n / 10000).toFixed(n % 10000 ? 1 : 0)}만원` : won(n))} /></p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-stone-400">하루 주문 수는 예시예요. 막대를 움직여 맞춰 보세요.</p>
          </Glass>

          <Glass className="flex flex-col items-center p-5 text-center">
            <Ring value={Math.max(0, upload)} size={96} />
            <p className="mt-2 text-sm font-bold">{upload < 0 ? "등록 준비 완료" : upload < 100 ? "쿠팡 OPEN API로 올리는 중" : "승인 요청 완료"}</p>
            <ul className="mt-3 w-full space-y-1.5 text-left text-[13px]">
              {["이미지 업로드", "상세페이지 연결", "옵션·고시정보 생성", "승인 요청"].map((x, i) => {
                const on = upload >= (i + 1) * 25;
                return <li key={x} className={`flex items-center gap-2 ${on ? "text-stone-900" : "text-stone-400"}`}><span className={on ? "text-emerald-600" : ""}>{on ? "✓" : "○"}</span>{x}</li>;
              })}
            </ul>
            {!origin && upload < 0 && (
              <form className="mt-4 w-full text-left" onSubmit={(e) => { e.preventDefault(); setEntered(parseOrigin(typed)); }}>
                <label className="block text-xs font-semibold text-rose-600">원산지를 입력해야 등록할 수 있어요
                  <span className="mt-1.5 flex gap-2">
                    <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="예) 러시아, 국내산" className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900" />
                    <button type="submit" disabled={!parseOrigin(typed)} className="rounded-xl bg-stone-900 px-3.5 text-sm font-bold text-white disabled:opacity-40">확인</button>
                  </span>
                </label>
              </form>
            )}
            {!auto && origin && upload < 0 && <button type="button" onClick={() => setUpload(0)} className="mt-4 w-full rounded-xl bg-emerald-600 py-3 text-sm font-extrabold text-white hover:bg-emerald-700">쿠팡에 자동 등록</button>}
            {!auto && upload >= 100 && <button type="button" onClick={onDone} className="mt-4 w-full rounded-xl bg-stone-900 py-3 text-sm font-extrabold text-white">주문이 들어오면? →</button>}
          </Glass>
        </div>
      </div>

      {/* 예약 판매 전략 */}
      <Glass className="p-6">
        <div className="flex flex-wrap items-center gap-3">
          <AiOrb />
          <div className="mr-auto"><p className="text-base font-extrabold">AI 예약 판매 전략</p><p className="text-xs text-stone-500">{item} 제철({season?.months.join("·") ?? "-"}월) · 지금 {nowM}월 기준</p></div>
        </div>
        <ol className="mt-5 grid gap-3 md:grid-cols-4">
          {[
            { t: "예약 오픈", d: peak.length ? `${peak[0]}월 첫 출하 2주 전` : "출하 2주 전", s: "‘예약 판매’ 표기 + 도착 희망일 선택 옵션" },
            { t: "얼리버드 가격", d: `${won(Math.round((sell * 0.95) / 100) * 100 - 10)} (−5%)`, s: `첫 100건 한정 · 건당 마진 ${won(unit - Math.round(sell * 0.05))}` },
            { t: "출고 일정", d: `매일 ${product.deadline} 마감 → 당일 발주`, s: "윙스팜 B2B 출고일에 맞춰 순서대로 발송" },
            { t: "본 판매 전환", d: peak.length ? `${peak[0]}~${season!.months.at(-1)}월` : "제철 내내", s: `정가 ${won(sell)} · 광고비 ${ad}%로 순위 유지` },
          ].map((x, i) => (
            <li key={x.t} className="wf-up rounded-2xl border border-stone-200 bg-white p-4" style={{ animationDelay: `${i * 110}ms` }}>
              <span className="grid size-7 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white">{i + 1}</span>
              <p className="mt-2 text-sm font-bold">{x.t}</p>
              <p className="mt-1 text-sm font-semibold text-emerald-800">{x.d}</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">{x.s}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-100">
          💡 {season?.tip ?? "산지 사정에 따라 출고일이 달라질 수 있어요."} · 예약 판매는 상세페이지와 옵션명에 <b>예상 출고일</b>을 꼭 적어 주세요.
        </div>
      </Glass>
    </div>
  );
}

/* ───────── 5. 주문 처리 ───────── */
/** 3단계 상세페이지를 미리보기로만 띄운다 (편집기 미리보기 창이 바로 열리고, 닫으면 팝업도 닫힘) */
function DetailPreview({ id, onClose }: { id: string; onClose: () => void }) {
  useEffect(() => {
    const onMsg = (e: MessageEvent) => e.origin === window.location.origin && e.data === "wingsfarm:close-preview" && onClose();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("message", onMsg);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("message", onMsg); window.removeEventListener("keydown", onKey); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] bg-stone-950/95" role="dialog" aria-modal="true" aria-label="상세페이지 미리보기">
      <p className="absolute inset-x-0 top-1/2 text-center text-sm text-white/60">상세페이지를 그리는 중…</p>
      <iframe title="상세페이지 미리보기" src={`/detail-page/${id}?preview=1`} className="relative h-full w-full border-0" />
      <button type="button" onClick={onClose} className="absolute right-4 top-3 z-10 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25">닫기 ✕</button>
    </div>
  );
}

/** 시연 화면: 주문·송장 번호와 이름은 가려서 보여 준다 */
const maskNo = (s: string) => (s.length > 6 ? `${s.slice(0, 3)}${"*".repeat(s.length - 5)}${s.slice(-2)}` : s);
const maskName = (s: string) => (s.length >= 2 ? `${s[0]}*${s.length > 2 ? s.slice(-1) : ""}` : s);
const NODES = ["쿠팡 새 주문", "AI 확인", "상품준비중", "B2B 발주", "송장 발급", "쿠팡 송장 등록"];
function Fulfill({ product, auto, onDone }: { product: Product; auto: boolean; onDone: () => void }) {
  const name = cleanName(product);
  const orders = [
    { id: "3112051122330", who: "김하늘", where: "서울 마포구", qty: 1 },
    { id: "3112051122331", who: "이도윤", where: "경기 성남시", qty: 2 },
    { id: "3112051122332", who: "박서준", where: "제주 제주시", qty: 1 },
  ];
  const unit = minPrice(product) + shipCost(product);
  const [tick, setTick] = useState(-1);
  const total = (orders.length - 1) * 2 + NODES.length;
  const finish = useRef(onDone);
  finish.current = onDone;
  useEffect(() => { if (auto && tick < 0) { const t = setTimeout(() => setTick(0), 500); return () => clearTimeout(t); } }, [auto, tick]);
  useEffect(() => {
    if (tick < 0 || tick >= total) return;
    const t = setTimeout(() => setTick((x) => x + 1), 520);
    return () => clearTimeout(t);
  }, [tick, total]);
  useEffect(() => { if (tick >= total && auto) { const t = setTimeout(() => finish.current(), 1400); return () => clearTimeout(t); } }, [tick, total, auto]);
  const stageOf = (i: number) => Math.max(-1, Math.min(NODES.length - 1, tick - i * 2));
  const paid = orders.filter((_, i) => stageOf(i) >= 3).reduce((s, o) => s + unit * o.qty, 0);
  const allDone = tick >= total;

  return (
    <div className="space-y-5">
      <Glass className="p-6">
        <div className="flex flex-wrap items-center gap-4">
          <div className="mr-auto"><p className="text-sm font-bold">실시간 처리 파이프라인</p><p className="text-xs text-stone-500">5분마다 쿠팡 새 주문을 확인해요</p></div>
          <div className="text-right"><p className="text-[10px] text-stone-400">예치금 잔액</p><p className="text-lg font-extrabold tabular-nums"><CountTo value={500000 - paid} format={(n) => won(n)} /></p></div>
          {!auto && tick < 0 && <button type="button" onClick={() => setTick(0)} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-700">▶ 새 주문 3건 처리</button>}
        </div>
        <div className="relative mt-7 grid grid-cols-6 gap-2">
          <span aria-hidden className="absolute left-[8%] right-[8%] top-5 h-px bg-gradient-to-r from-emerald-400/50 via-stone-300 to-emerald-400/50" />
          {tick >= 0 && !allDone && <span aria-hidden className="wf-anim absolute top-[17px] size-1.5 rounded-full bg-amber-400 shadow-[0_0_12px_#f59e0b]" style={{ animation: "wf-flow 1.6s linear infinite" }} />}
          {NODES.map((n, k) => {
            const active = orders.some((_, i) => stageOf(i) === k);
            const passed = orders.every((_, i) => stageOf(i) >= k);
            return (
              <div key={n} className="relative z-10 flex flex-col items-center text-center">
                <span className={`grid size-10 place-items-center rounded-2xl text-xs font-bold transition ${active ? "bg-emerald-600 text-white shadow-[0_0_28px_-2px_rgba(52,211,153,.9)]" : passed ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-400/40" : "bg-stone-100 text-stone-400 ring-1 ring-stone-200"}`}>{k + 1}</span>
                <span className={`mt-2 text-[11px] font-semibold ${active || passed ? "text-stone-800" : "text-stone-400"}`}>{n}</span>
              </div>
            );
          })}
        </div>
      </Glass>
      <div className="grid gap-3">
        {orders.map((o, i) => {
          const st = stageOf(i);
          return (
            <Glass key={o.id} className="flex flex-wrap items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{name} <span className="text-stone-500">× {o.qty}</span></p>
                <p className="text-xs text-stone-500">주문 <span className="font-mono">{maskNo(o.id)}</span> · {maskName(o.who)} · {o.where}</p>
                {st >= 3 && <p className="wf-up mt-1 text-xs text-emerald-700">↳ B2B 발주 · 예치금 {won(unit * o.qty)} 차감</p>}
                {st >= 4 && <p className="wf-up text-xs text-stone-600">↳ {product.carrier} 송장 <span className="font-mono">{maskNo(`6${o.id.slice(-9)}`)}</span></p>}
              </div>
              <div className="flex w-44 gap-1">{NODES.map((_, k) => <span key={k} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${k <= st ? "bg-emerald-400" : "bg-stone-200"}`} />)}</div>
              <span className={`w-28 rounded-full px-2.5 py-1 text-center text-[11px] font-bold ${st === NODES.length - 1 ? "bg-emerald-600 text-white" : st >= 0 ? "bg-stone-200 text-stone-800" : "bg-stone-100 text-stone-400"}`}>{st >= 0 ? NODES[st] : "대기"}</span>
            </Glass>
          );
        })}
      </div>
      {allDone && !auto && <div className="wf-up flex justify-end"><button type="button" onClick={onDone} className="rounded-xl bg-white px-5 py-2.5 text-sm font-extrabold text-[#03140c]">고객 문의가 오면? →</button></div>}
    </div>
  );
}

/* ───────── 6. CS ───────── */
const QS = [
  { q: "오늘 주문하면 언제 받을 수 있나요?", tag: "배송 문의", auto: true },
  { q: "선물용으로 보내려는데 포장이 깔끔하게 되나요?", tag: "포장 문의", auto: true },
  { q: "받았는데 몇 개가 상태가 안 좋아요. 환불되나요?", tag: "파손·환불", auto: false },
];
function Support({ product, onDone }: { product: Product; onDone: () => void }) {
  const name = cleanName(product);
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<"ask" | "think" | "answer">("ask");
  const [answers, setAnswers] = useState<string[]>([]);
  const finish = useRef(onDone);
  finish.current = onDone;

  useEffect(() => {
    if (i >= QS.length) { finish.current(); return; }
    if (phase === "ask") { const t = setTimeout(() => setPhase("think"), 700); return () => clearTimeout(t); }
    if (phase === "think") {
      let alive = true;
      fetch("/api/coupang-center/cs/draft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: QS[i].q, product: name }) })
        .then((r) => r.json()).catch(() => ({}))
        .then((r: { draft?: string }) => { if (!alive) return; setAnswers((a) => [...a, r.draft || "문의 감사합니다. 확인 후 빠르게 안내드리겠습니다."]); setPhase("answer"); });
      return () => { alive = false; };
    }
  }, [i, phase, name]);

  return (
    <Glass className="p-5 md:p-6">
      <div className="flex items-center gap-3 border-b border-stone-200 pb-4">
        <AiOrb busy={phase === "think"} />
        <div className="flex-1"><p className="text-sm font-bold">쿠팡 고객 문의 · AI 상담</p><p className="text-xs text-stone-500">{name}</p></div>
        <span className="text-xs text-stone-500">{Math.min(i, QS.length)} / {QS.length} 처리</span>
      </div>
      <div className="mt-5 space-y-5">
        {QS.slice(0, Math.min(i + 1, QS.length)).map((x, k) => {
          const showAnswer = k < i || phase === "answer";
          return (
            <div key={x.q} className="space-y-2.5">
              <div className="wf-up flex justify-start">
                <div className="max-w-[80%] rounded-2xl rounded-tl-md bg-stone-100 px-4 py-3 text-sm">
                  <p className="mb-1 text-[10px] font-bold text-stone-400">고객 · {x.tag}</p>{x.q}
                </div>
              </div>
              {k === i && phase === "think" && (
                <div className="flex justify-end"><div className="flex gap-1 rounded-2xl bg-emerald-50 px-4 py-3">{[0, 1, 2].map((d) => <span key={d} className="wf-anim size-1.5 rounded-full bg-emerald-500" style={{ animation: `wf-dots 1s ${d * 0.15}s infinite` }} />)}</div></div>
              )}
              {showAnswer && answers[k] && (
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-relaxed text-stone-800">
                    <p className="mb-1 flex items-center gap-2 text-[10px] font-bold">
                      <span className="text-emerald-700">윙스팜AI</span>
                      <span className={`rounded-full px-2 py-0.5 ${x.auto ? "bg-emerald-600 text-white" : "bg-amber-300 text-amber-950"}`}>{x.auto ? "자동 답변 등록" : "담당자 확인 요청 · 초안"}</span>
                    </p>
                    {k === i && phase === "answer" ? <Typewriter text={answers[k]} speed={14} onDone={() => setTimeout(() => { setPhase("ask"); setI((n) => n + 1); }, 900)} /> : answers[k]}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Glass>
  );
}

/* ───────── 프로젝트 (이 브라우저에 저장) ───────── */
type AutoProject = {
  id: string; name: string; createdAt: string; updatedAt: string;
  step: number; maxStep: number; item: string | null; productId: string | null; detailId: string | null; finished: boolean; image: string | null;
};
// shortcut: 프로젝트 목록은 이 브라우저(localStorage)에만 저장한다. 여러 PC·수강생이 함께 보려면 Supabase 로 옮긴다.
const KEY = "wingsfarm-auto-projects";
const loadAll = (): AutoProject[] => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
const saveAll = (list: AutoProject[]) => localStorage.setItem(KEY, JSON.stringify(list));
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "방금" : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`;
};

export default function AutomationPage() {
  const [list, setList] = useState<AutoProject[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    setList(loadAll());
    setOpenId(new URLSearchParams(window.location.search).get("p"));
  }, []);
  const setUrl = (id: string | null) => window.history.replaceState(null, "", id ? `/pipeline?p=${id}` : "/pipeline");
  const open = (id: string | null) => { setOpenId(id); setUrl(id); setList(loadAll()); };
  const create = () => {
    const now = new Date().toISOString();
    const p: AutoProject = { id: Math.random().toString(36).slice(2, 10), name: `새 자동화 ${(list?.length ?? 0) + 1}`, createdAt: now, updatedAt: now, step: 0, maxStep: 0, item: null, productId: null, detailId: null, finished: false, image: null };
    saveAll([p, ...loadAll()]);
    open(p.id);
  };
  const remove = (id: string) => {
    if (!confirm("이 자동화 프로젝트를 목록에서 지울까요? (만든 상세페이지는 상세페이지 목록에 남아요)")) return;
    const next = loadAll().filter((x) => x.id !== id);
    saveAll(next);
    setList(next);
  };
  const current = list?.find((x) => x.id === openId);
  if (list === null) return <div className="fixed inset-0 z-50 bg-[#f5f6f1]" />;
  if (current) {
    return (
      <Workspace key={current.id} project={current} onBack={() => open(null)}
        onSave={(p) => saveAll(loadAll().map((x) => (x.id === p.id ? p : x)))} />
    );
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#f5f6f1] text-stone-900">
      <style>{KEYFRAMES}</style>
      <div aria-hidden className="pointer-events-none fixed -left-40 -top-40 size-[38rem] rounded-full bg-emerald-300/30 blur-[120px]" />
      <div aria-hidden className="pointer-events-none fixed -bottom-52 right-[-10rem] size-[42rem] rounded-full bg-amber-200/30 blur-[140px]" />
      <header className="relative z-10 flex h-16 items-center gap-3 border-b border-stone-200 px-5 md:px-8">
        <AiOrb />
        <div className="mr-auto leading-tight">
          <p className="text-[15px] font-extrabold tracking-tight">윙스팜AI 자동화</p>
          <p className="text-[11px] font-medium text-stone-500">소싱부터 CS까지, AI가 처리해요</p>
        </div>
        <AppLink href="/" className="rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100">← 윙스팜AI</AppLink>
      </header>
      <main className="relative z-10 mx-auto max-w-6xl px-5 py-10 md:px-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-emerald-700">Projects</p>
            <h1 className="mt-2 bg-gradient-to-r from-stone-900 via-stone-900 to-emerald-700 bg-clip-text text-4xl font-extrabold tracking-[-0.035em] text-transparent md:text-5xl">자동화 프로젝트</h1>
            <p className="mt-2 text-[15px] text-stone-500">상품 하나가 프로젝트 하나예요. 소싱부터 CS까지 진행 상황이 저절로 저장돼요.</p>
          </div>
          <button type="button" onClick={create} className="wf-anim rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 px-6 py-3.5 text-sm font-extrabold text-white" style={{ animation: "wf-glow 2.6s ease-in-out infinite" }}>
            + 새 자동화 시작
          </button>
        </div>

        {list.length === 0 ? (
          <Glass className="wf-up mt-10 flex flex-col items-center px-6 py-16 text-center">
            <AiOrb size={56} />
            <p className="mt-5 text-xl font-extrabold">첫 자동화 프로젝트를 만들어 보세요</p>
            <p className="mt-2 max-w-md text-sm text-stone-500">AI가 이번 달 잘 팔릴 품목을 고르고, 상세페이지·쿠팡 등록·주문·CS까지 이어서 처리해요.</p>
            <button type="button" onClick={create} className="mt-6 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-extrabold text-white hover:bg-emerald-700">+ 새 자동화 시작</button>
          </Glass>
        ) : (
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p, i) => {
              const steps = p.finished ? 6 : p.maxStep;
              return (
                <li key={p.id} className="wf-up" style={{ animationDelay: `${i * 60}ms` }}>
                  <Glass className="group overflow-hidden transition hover:-translate-y-1 hover:shadow-[0_30px_60px_-30px_rgba(6,95,70,.45)]">
                    <button type="button" onClick={() => open(p.id)} className="block w-full text-left">
                      <div className="relative h-36 overflow-hidden bg-gradient-to-br from-emerald-100 to-amber-50">
                        {p.image ? <img src={imageUrl(p.image)} alt="" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" /> : <div className="grid h-full place-items-center"><AiOrb size={44} /></div>}
                        <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-bold ${p.finished ? "bg-emerald-600 text-white" : "bg-white/90 text-stone-800"}`}>{p.finished ? "6단계 완료" : `${STEPS[Math.min(p.step, 5)].t} 중`}</span>
                      </div>
                      <div className="p-4">
                        <p className="truncate text-base font-extrabold">{p.name}</p>
                        <p className="mt-0.5 text-xs text-stone-500">{p.item ? `품목 ${p.item}` : "품목 고르기 전"} · {ago(p.updatedAt)} 수정</p>
                        <div className="mt-3 flex gap-1">{STEPS.map((_, k) => <span key={k} className={`h-1.5 flex-1 rounded-full ${k < steps || (k === p.step && !p.finished) ? (k === p.step && !p.finished ? "bg-amber-300" : "bg-emerald-500") : "bg-stone-200"}`} />)}</div>
                      </div>
                    </button>
                    <div className="flex items-center justify-between border-t border-stone-200 px-4 py-2.5">
                      <span className="text-[11px] text-stone-400">{new Date(p.createdAt).toLocaleDateString("ko-KR")} 시작</span>
                      <button type="button" onClick={() => remove(p.id)} className="text-xs font-semibold text-stone-400 hover:text-rose-600">삭제</button>
                    </div>
                  </Glass>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
