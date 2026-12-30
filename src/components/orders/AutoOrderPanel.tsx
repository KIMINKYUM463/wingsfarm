"use client";

import { errorMessage } from "@/lib/http";
import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Notice, Switch } from "@/components/ui";
import { needsSheet, stateText, type AutoSettings, type Job } from "@/lib/autoOrder";
import { TurnupOrder } from "./TurnupOrder";

type Status = {
  coupang: boolean;
  settings: AutoSettings;
  counts: { new: number; unsent: number; check: number };
  jobs: Job[];
  log: { at: string; text: string }[];
  running: string | null;
  setup?: string[];
  error?: string;
};

const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const STATE_TONE: Record<Job["state"], "default" | "good" | "warn" | "loss" | "info"> = { new: "info", check: "loss", invoiced: "good" };

/** 위에서 아래로 이어지는 단계 — 왼쪽 번호와 세로줄이 순서를 보여 준다 */
function Step({ n, who, title, badge, last, children }: { n: number; who: "auto" | "me"; title: string; badge?: string; last?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative flex gap-4">
      <div className="flex flex-col items-center">
        <span className={`z-10 flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${who === "me" ? "bg-amber-500" : "bg-emerald-600"}`}>{n}</span>
        {!last && <span className="mt-1 w-0.5 flex-1 bg-stone-200" aria-hidden />}
      </div>
      <div className={`mb-4 flex-1 rounded-xl border p-4 ${who === "me" ? "border-amber-300 bg-amber-50/60" : "border-stone-200"}`}>
        <div className="mb-2 flex items-center gap-2">
          <b className="text-stone-800">{title}</b>
          <Badge tone={who === "me" ? "warn" : "good"}>{badge ?? (who === "me" ? "직접" : "자동")}</Badge>
        </div>
        {children}
      </div>
    </li>
  );
}

export function AutoOrderPanel() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "good" | "loss"; text: string } | null>(null);

  const post = useCallback(async (body: Record<string, unknown>, label = "") => {
    setBusy(label || String(body.action));
    setMsg(null);
    try {
      const res = await fetch("/api/auto-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json()) as Status & { error?: string; result?: { added: number; turnup?: { count?: number; unlinked?: number; failed?: number; error?: string } } };
      if (json.settings) setS(json);
      if (json.error) setMsg({ tone: "loss", text: json.error });
      return json;
    } catch (err) {
      setMsg({ tone: "loss", text: errorMessage(err, "처리하지 못했어요. 다시 시도해 주세요.") });
      return null;
    } finally {
      setBusy("");
    }
  }, []);

  const load = useCallback(
    () =>
      fetch("/api/auto-order")
        .then((r) => r.json())
        .then((j: Status) => (j.settings ? setS(j) : setMsg({ tone: "loss", text: j.error ?? "자동 발주 상태를 불러오지 못했어요." })))
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const collectNow = async () => {
    const j = await post({ action: "collect" }, "주문 모으기");
    const t = j?.result?.turnup;
    const turnup = t ? (t.error ? ` 턴업팜 발주 실패: ${t.error}` : ` 턴업팜에 ${t.count ?? 0}건 발주했어요.${t.unlinked ? ` 상품을 못 고른 ${t.unlinked}건은 2단계에서 골라 주세요.` : ""}${t.failed ? ` 실패 ${t.failed}건` : ""}`) : "";
    if (j?.result) setMsg({ tone: t?.error || t?.failed ? "loss" : "good", text: `새 주문 ${j.result.added}건을 모았어요.${turnup || (j.counts.unsent ? " 아래 2단계에서 턴업팜에 발주해 주세요." : "")}` });
  };

  if (!s) return msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : <Card>불러오는 중…</Card>;
  const set = (patch: Partial<AutoSettings>) => post({ action: "settings", settings: patch });

  return (
    <div className="space-y-5">
      {!s.coupang && <Notice tone="warn">쿠팡 윙 Open API 키가 없어요. 내 API 키에서 넣어 주세요.</Notice>}
      {!!s.setup?.length && <Notice tone="warn">Vercel 환경변수에 넣고 다시 배포해 주세요: {s.setup.join(", ")}</Notice>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <Card title="하루 흐름">
        <p className="mb-4 text-sm text-stone-600">주문은 윙스팜이 모으고, 발주는 턴업에 넣어요.</p>
        <ol className="max-w-3xl">
          <Step n={1} who="auto" title="쿠팡 주문 모으기">
            <p className="mb-3 text-sm text-stone-600">결제완료 주문을 모아 쿠팡에서 상품준비중으로 바꿔요. 고객 단순 취소를 막아 줘요. 두 가지 방법 중 편한 걸 쓰세요.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-stone-200 p-4">
                <p className="mb-1 font-semibold text-stone-800">⏰ 예약으로 자동 모으기</p>
                <p className="mb-3 text-xs text-stone-500">켜 두면 정한 시각마다 알아서 모아요.</p>
                <Switch on={s.settings.orderOn} onChange={(v) => set({ orderOn: v })} label="주문 모으기 예약" />
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-stone-600">시각</span>
                  {s.settings.orderTimes.map((t) => (
                    <span key={t} className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2 py-1">
                      {t}
                      <button type="button" aria-label={`${t} 빼기`} className="text-stone-400 hover:text-rose-600" onClick={() => set({ orderTimes: s.settings.orderTimes.filter((x) => x !== t) })}>
                        ✕
                      </button>
                    </span>
                  ))}
                  <input type="time" aria-label="예약 시각 추가" title="시각 추가" onChange={(e) => e.target.value && set({ orderTimes: [...s.settings.orderTimes, e.target.value] })} value="" className="rounded-lg border border-stone-300 px-2 py-1" />
                </div>
              </div>
              <div className="flex flex-col rounded-xl border border-stone-200 p-4">
                <p className="mb-1 font-semibold text-stone-800">▶ 지금 바로 모으기</p>
                <p className="mb-3 text-xs text-stone-500">누르면 바로 모아요.</p>
                <Button className="mt-auto w-full" disabled={!!busy || !s.coupang} onClick={collectNow}>
                  {busy === "주문 모으기" ? "모으는 중…" : "지금 모으기"}
                </Button>
              </div>
            </div>
          </Step>

          <Step n={2} who={s.settings.turnupOn ? "auto" : "me"} title="턴업팜에 발주">
            <TurnupOrder jobs={s.jobs.filter(needsSheet)} reload={load} disabled={!!busy || !s.coupang} auto={!!s.settings.turnupOn} setAuto={(v) => set(v ? { turnupOn: true, orderOn: true } : { turnupOn: false })} />
          </Step>

          <Step n={3} who="me" title="턴업팜에서 입금·결제">
            <p className="text-sm text-stone-600">턴업팜 <b>예치금·결제</b>에서 예치금을 충전(입금)하고 발주를 결제하면 턴업이 출고해요.</p>
          </Step>

          <Step n={4} who="auto" title="쿠팡 송장 자동 입력" last>
            <p className="text-sm text-stone-600">턴업팜 발주에 운송장이 붙으면 <b>내 쿠팡 윙에 송장을 자동으로 넣어요.</b> (자동 발주를 켰을 때 20분마다)</p>
          </Step>
        </ol>
        <p className="mt-1 text-xs text-stone-500">{s.setup ? "예약은 정한 시각이 지나고 10분 안에 돌아요." : "예약은 윙스팜 서버가 켜져 있을 때 돌아요. 꺼져 있던 동안의 예약은 켜지면 바로 한 번 돌아요."}</p>
      </Card>

      <Card title={`진행 상황${s.counts.check ? ` · 확인 필요 ${s.counts.check}건` : ""}`}>
        {s.jobs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr>
                  <th className="py-2 pr-3">들어온 때</th>
                  <th className="pr-3">상품</th>
                  <th className="pr-3">상태</th>
                  <th className="pr-3">운송장</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {s.jobs.map((j) => (
                  <tr key={j.box} className="border-t border-stone-100 align-top">
                    <td className="whitespace-nowrap py-2 pr-3 text-stone-500">{when(j.at)}</td>
                    <td className="pr-3">
                      {j.items.map((it) => `${it.name} ×${it.qty}`).join(", ")}
                      {j.message && <p className="text-xs text-rose-600">{j.message}</p>}
                    </td>
                    <td className="whitespace-nowrap pr-3">
                      <Badge tone={STATE_TONE[j.state]}>{stateText(j)}</Badge>
                    </td>
                    <td className="whitespace-nowrap pr-3 text-xs text-stone-500">{j.invoice ? `${j.courier} ${j.invoice}` : ""}</td>
                    <td className="whitespace-nowrap text-xs">
                      {j.state === "new" && !j.b2b && (
                        <button
                          type="button"
                          disabled={!!busy}
                          className="text-stone-500 underline"
                          onClick={() => confirm("이 주문을 목록에서 숨길까요?\n쿠팡 주문은 그대로 남아요.") && post({ action: "hide", box: j.box })}
                        >
                          숨기기
                        </button>
                      )}
                      {j.state === "check" && (
                        <>
                          <button type="button" disabled={!!busy} className="mr-2 text-stone-500 underline" onClick={() => post({ action: "reset", box: j.box, to: "new" })}>
                            운송장 대기로
                          </button>
                          <button type="button" disabled={!!busy} className="text-stone-500 underline" onClick={() => post({ action: "reset", box: j.box, to: "invoiced" })}>
                            처리 끝
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-stone-500">아직 모은 주문이 없어요. ‘지금 모으기’를 눌러 보세요.</p>
        )}
      </Card>

      <Card title="진행 기록">
        {s.log.length ? (
          <ul className="space-y-1 text-sm">
            {s.log.map((l, i) => (
              <li key={i}>
                <span className="mr-2 text-xs text-stone-400">{when(l.at)}</span>
                {l.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-stone-500">기록이 없어요.</p>
        )}
      </Card>
    </div>
  );
}
