"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { products as B2B } from "@/lib/b2b/products";
import type { Product } from "@/lib/b2b/types";

/**
 * 자동화 흐름 시연: 쿠팡 새 주문 → 윙스팜 B2B 자동 발주(예치금 차감) → 쿠팡 상품준비중 → 송장 발급 → 쿠팡 송장 자동 등록.
 * shortcut: 화면 시연용. 쿠팡 주문은 실제로 읽기만 하고, 그 뒤 단계는 흉내만 낸다(쿠팡·B2B에 아무것도 쓰지 않음).
 *           실제 자동화는 B2B 서버(supabase/b2b.sql)·쿠팡 키 서버 보관·예약 작업이 생기면 이 단계를 그대로 실제 호출로 바꾼다.
 */
type Order = { key: string; orderId: number; productName: string; optionName: string; qty: number; receiver: string; address: string };
type Step = 0 | 1 | 2 | 3 | 4 | 5;
type Run = { step: Step; match?: Product; amount?: number; b2bId?: string; tracking?: string; stop?: string };

const STAGES = [
  { t: "새 주문 수집", d: "쿠팡 결제완료 주문을 5분마다 가져와요" },
  { t: "상품 연결 확인", d: "쿠팡 상품 ↔ 윙스팜 B2B 상품" },
  { t: "B2B 자동 발주", d: "발주하고 예치금에서 빼요" },
  { t: "쿠팡 상품준비중", d: "고객에게 준비 중으로 보여요" },
  { t: "송장 발급", d: "윙스팜이 출고하면 송장이 나와요" },
  { t: "송장 자동 등록", d: "쿠팡에 송장을 넣고 배송 안내" },
] as const;

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const SHIP = 4000;
const START_BALANCE = 300_000;

const SAMPLE: Order[] = [
  { key: "s1", orderId: 31104696823961, productName: "제주 노지 감귤 5kg 로얄과", optionName: "5kg 로얄과", qty: 1, receiver: "임소연", address: "전라북도 전주시 덕진구" },
  { key: "s2", orderId: 31104697450561, productName: "골드키위 3kg 산지직송", optionName: "3kg", qty: 2, receiver: "최준희", address: "인천광역시 계양구" },
  { key: "s3", orderId: 31104700998654, productName: "생물 고등어 2손", optionName: "2손", qty: 1, receiver: "박민석", address: "부산광역시 수영구" },
  { key: "s4", orderId: 31104701112233, productName: "히알루론 수분 크림 100ml", optionName: "1개", qty: 1, receiver: "김하늘", address: "서울특별시 마포구" },
];

/** 이름 겹침으로 B2B 상품 고르기 (시연용 자동 추천) */
const tokens = (s: string) =>
  s.replace(/\[[^\]]*\]|\([^)]*\)|[0-9.]+\s*(kg|g|ml|개|박스|손|미|입)?/gi, " ").replace(/[^가-힣a-zA-Z ]/g, " ").split(/\s+/).filter((w) => w.length >= 2);
function matchB2B(name: string): Product | undefined {
  const mine = tokens(name);
  let best: Product | undefined, score = 0;
  for (const p of B2B) {
    if (p.soldOut) continue;
    const s = tokens(p.name).filter((w) => mine.some((m) => m.includes(w) || w.includes(m))).length;
    if (s > score) { best = p; score = s; }
  }
  return score > 0 ? best : undefined;
}

export default function Automation({ orders: real }: { orders: Order[] | null }) {
  const orders = useMemo(() => (real && real.length ? real.slice(0, 8) : SAMPLE), [real]);
  const usingSample = !real || real.length === 0;
  const [auto, setAuto] = useState(true);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [log, setLog] = useState<{ at: string; text: string; tone?: "ok" | "warn" }[]>([]);
  const [playing, setPlaying] = useState(false);
  const [balance, setBalance] = useState(START_BALANCE);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const counts = STAGES.map((_, i) => orders.filter((o) => (runs[o.key]?.step ?? -1) >= i && !(runs[o.key]?.stop && (runs[o.key]?.step ?? 0) < i)).length);
  const done = orders.filter((o) => runs[o.key]?.step === 5).length;
  const held = orders.filter((o) => runs[o.key]?.stop).length;

  const reset = () => { if (timer.current) clearTimeout(timer.current); setRuns({}); setLog([]); setBalance(START_BALANCE); setPlaying(false); };

  /** 주문을 하나씩, 단계별로 0.6초 간격 진행 */
  const play = () => {
    reset();
    setPlaying(true);
    const now = () => new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const push = (text: string, tone?: "ok" | "warn") => setLog((l) => [{ at: now(), text, tone }, ...l].slice(0, 40));
    let bal = START_BALANCE;
    const queue: (() => void)[] = [];
    queue.push(() => push(`쿠팡에서 새 주문 ${orders.length}건을 가져왔어요`));
    orders.forEach((o, i) => {
      const set = (r: Run) => setRuns((s) => ({ ...s, [o.key]: { ...s[o.key], ...r } }));
      const match = matchB2B(o.productName);
      const amount = match ? Math.min(...match.options.map((x) => x.price)) * o.qty + SHIP : 0;
      queue.push(() => set({ step: 0 }));
      queue.push(() => {
        if (!match) { set({ step: 1, stop: "연결할 B2B 상품이 없어 발주하지 않았어요" }); push(`${o.productName.slice(0, 18)} → B2B 상품 연결 필요 (자동 발주 안 함)`, "warn"); return; }
        set({ step: 1, match });
        push(`${o.productName.slice(0, 18)} ↔ B2B '${match.name.slice(0, 18)}' 연결`);
      });
      if (!match) return;
      queue.push(() => {
        if (bal < amount) { set({ step: 2, stop: "예치금이 모자라 발주를 멈췄어요" }); push(`예치금 부족 · ${won(amount)} 필요`, "warn"); return; }
        bal -= amount;
        setBalance(bal);
        set({ step: 2, amount, b2bId: `WF-${String(o.orderId).slice(-6)}-${i + 1}` });
        push(`윙스팜 B2B 발주 완료 · 예치금 ${won(amount)} 차감`, "ok");
      });
      queue.push(() => setRuns((s) => (s[o.key]?.stop ? s : { ...s, [o.key]: { ...s[o.key], step: 3 } })));
      queue.push(() => setRuns((s) => {
        if (s[o.key]?.stop) return s;
        const tracking = `6${String(o.orderId).slice(-9)}${i}`.slice(0, 12);
        push(`송장 발급 · CJ대한통운 ${tracking}`);
        return { ...s, [o.key]: { ...s[o.key], step: 4, tracking } };
      }));
      queue.push(() => setRuns((s) => {
        if (s[o.key]?.stop) return s;
        push(`쿠팡에 송장 등록 · ${o.receiver}님께 배송 안내`, "ok");
        return { ...s, [o.key]: { ...s[o.key], step: 5 } };
      }));
    });
    queue.push(() => { push("이번 회차 자동화 끝 · 다음 수집은 5분 뒤", "ok"); setPlaying(false); });
    const next = () => { const f = queue.shift(); if (!f) return; f(); timer.current = setTimeout(next, 600); };
    next();
  };

  return (
    <div className="space-y-5">
      {/* 머리: 스위치 + 숫자 */}
      <section className="relative overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-white via-white to-emerald-50/70 p-6 shadow-[0_24px_60px_-40px_rgba(6,95,70,.45)] md:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-emerald-200/30 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">시연 화면 · 쿠팡·B2B에 실제로 반영되지 않아요</span>
            <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-stone-900 md:text-[28px]">주문이 들어오면, 발주부터 송장까지 알아서</h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">쿠팡 새 주문을 가져와 윙스팜 B2B에 자동 발주하고, 송장이 나오면 쿠팡에 바로 넣어요. 연결 안 된 상품이나 예치금이 모자란 주문은 멈추고 알려 드려요.</p>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 shadow-sm">
            <div>
              <p className="text-sm font-bold text-stone-900">자동 발주</p>
              <p className="text-xs text-stone-500">{auto ? "켜짐 · 5분마다 확인" : "꺼짐"}</p>
            </div>
            <button type="button" role="switch" aria-checked={auto} onClick={() => setAuto((v) => !v)}
              className={`relative h-7 w-12 rounded-full transition ${auto ? "bg-emerald-600" : "bg-stone-300"}`}>
              <span className={`absolute top-1 size-5 rounded-full bg-white shadow transition ${auto ? "left-6" : "left-1"}`} />
            </button>
          </div>
        </div>
        <dl className="relative mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["새 주문", `${orders.length}건`, usingSample ? "예시 주문" : "실제 쿠팡 주문"],
            ["자동 발주", `${orders.filter((o) => (runs[o.key]?.step ?? 0) >= 2 && !runs[o.key]?.stop).length}건`, "윙스팜 B2B"],
            ["송장 등록", `${done}건`, held ? `확인 필요 ${held}건` : "쿠팡 배송 안내"],
            ["예치금 잔액", won(balance), `시작 ${won(START_BALANCE)}`],
          ].map(([k, v, s]) => (
            <div key={k} className="rounded-2xl border border-stone-200/80 bg-white/80 p-4 backdrop-blur">
              <dt className="text-xs font-semibold text-stone-500">{k}</dt>
              <dd className="mt-1 text-xl font-extrabold tracking-tight text-stone-900 tabular-nums">{v}</dd>
              <p className="mt-0.5 text-[11px] text-stone-400">{s}</p>
            </div>
          ))}
        </dl>
      </section>

      {/* 흐름 */}
      <section className="rounded-3xl border border-stone-200/80 bg-white p-5 shadow-sm md:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="mr-auto text-base font-bold text-stone-900">자동화 흐름</h3>
          <button type="button" onClick={reset} disabled={playing} className="rounded-xl border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-600 hover:bg-stone-50 disabled:opacity-40">처음으로</button>
          <button type="button" onClick={play} disabled={playing || !auto}
            className="rounded-xl bg-emerald-700 px-5 py-2 text-sm font-bold text-white shadow-[0_10px_24px_-12px_rgba(4,120,87,.8)] hover:bg-emerald-800 disabled:opacity-50">
            {playing ? "자동화 진행 중…" : "▶ 이번 회차 돌려 보기"}
          </button>
        </div>
        <ol className="mt-5 grid gap-2 md:grid-cols-6">
          {STAGES.map((s, i) => (
            <li key={s.t} className={`relative rounded-2xl border p-3.5 transition ${counts[i] ? "border-emerald-200 bg-emerald-50/60" : "border-stone-200 bg-stone-50/60"}`}>
              <div className="flex items-center justify-between">
                <span className={`grid size-7 place-items-center rounded-full text-xs font-bold ${counts[i] ? "bg-emerald-600 text-white" : "bg-white text-stone-400 ring-1 ring-stone-200"}`}>{i + 1}</span>
                <span className="text-lg font-extrabold tabular-nums text-stone-900">{counts[i]}</span>
              </div>
              <p className="mt-2 text-sm font-bold text-stone-900">{s.t}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-stone-500">{s.d}</p>
              {i < STAGES.length - 1 && <span aria-hidden className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 text-stone-300 md:block">›</span>}
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
        {/* 주문별 진행 */}
        <section className="rounded-3xl border border-stone-200/80 bg-white shadow-sm">
          <h3 className="border-b border-stone-100 px-5 py-4 text-base font-bold text-stone-900">주문별 진행 {usingSample && <span className="ml-1 text-xs font-medium text-stone-400">(쿠팡에 새 주문이 없어 예시로 보여요)</span>}</h3>
          <ul className="divide-y divide-stone-100">
            {orders.map((o) => {
              const r = runs[o.key];
              const step = r?.step ?? -1;
              return (
                <li key={o.key} className="px-5 py-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-stone-900">{o.productName}</p>
                      <p className="mt-0.5 text-xs text-stone-500">{o.optionName} · {o.qty}개 · {o.receiver} · {o.address}</p>
                      {r?.match && <p className="mt-1.5 text-xs text-emerald-800">↳ B2B <b>{r.match.name}</b>{r.amount ? ` · ${won(r.amount)}` : ""}{r.b2bId ? ` · 발주 ${r.b2bId}` : ""}</p>}
                      {r?.tracking && <p className="mt-0.5 text-xs text-stone-600">↳ CJ대한통운 <span className="font-mono">{r.tracking}</span></p>}
                      {r?.stop && <p className="mt-1.5 text-xs font-semibold text-amber-700">⚠ {r.stop}</p>}
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${r?.stop ? "bg-amber-100 text-amber-800" : step === 5 ? "bg-emerald-600 text-white" : step >= 0 ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-500"}`}>
                      {r?.stop ? "확인 필요" : step >= 0 ? STAGES[step].t : "대기"}
                    </span>
                  </div>
                  <div className="mt-3 flex gap-1" aria-hidden>
                    {STAGES.map((_, i) => (
                      <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${r?.stop && i >= step ? (i === step ? "bg-amber-400" : "bg-stone-100") : i <= step ? "bg-emerald-500" : "bg-stone-100"}`} />
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* 활동 기록 */}
        <section className="rounded-3xl border border-stone-200/80 bg-stone-900 p-5 text-stone-100 shadow-sm">
          <h3 className="text-sm font-bold">자동화 기록</h3>
          {log.length === 0 ? (
            <p className="mt-4 text-sm text-stone-400">'이번 회차 돌려 보기'를 누르면 여기 진행 기록이 쌓여요.</p>
          ) : (
            <ul className="mt-3 max-h-[28rem] space-y-2 overflow-y-auto pr-1 text-[13px]">
              {log.map((l, i) => (
                <li key={i} className="flex gap-2">
                  <span className="shrink-0 font-mono text-[11px] text-stone-500">{l.at}</span>
                  <span className={l.tone === "ok" ? "text-emerald-300" : l.tone === "warn" ? "text-amber-300" : "text-stone-200"}>{l.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
